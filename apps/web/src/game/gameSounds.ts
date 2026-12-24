import { isPushable, type Block, type BlockChange, type Command } from '@ruda/core';
import type { SoundName } from '../audio/voices';
import { MAX_CELL_SIZE, type CellRect } from '../renderer/camera';

/** Breaking a flat component (wire, torch, lever…) sounds lighter than breaking a block. */
const FLAT_PITCH = 1.5;
/** Each step of a delayer's delay sounds a minor third higher. */
const DELAY_STEP_PITCH = 2 ** (3 / 12);
/** Many blocks making the same sound in one frame are played once, only somewhat louder. */
const CROWD_GAIN_PER_DOUBLING = 0.3;
const MAX_CROWD_GAIN = 2;
/** How far to the sides sounds are placed by their position on screen. */
const STEREO_WIDTH = 0.6;

export interface CellSound {
  readonly sound: SoundName;
  readonly pitch: number;
}

/** The sound of a player's command that changed the world, from its cell before and after. */
export function commandSound(
  command: Command,
  before: Block | undefined,
  after: Block | undefined,
): CellSound | undefined {
  switch (command.kind) {
    case 'place':
      return after && { sound: isPushable(after) ? 'place' : 'placeFlat', pitch: 1 };
    case 'remove':
      return before && { sound: 'break', pitch: isPushable(before) ? 1 : FLAT_PITCH };
    case 'interact':
      return after && interactionSound(after);
    case 'label':
    case 'makeModule':
      return { sound: 'label', pitch: 1 };
    case 'paste': {
      // Only flat components, like a line of wire, sound as light as one of them set down.
      const { blocks, instances } = command.fragment;
      const flat = instances.length === 0 && !blocks.some(([, , block]) => isPushable(block));
      return { sound: flat ? 'placeFlat' : 'place', pitch: 1 };
    }
    case 'moveArea':
      return { sound: 'place', pitch: 1 };
    case 'removeArea':
      return { sound: 'break', pitch: 1 };
    case 'patch':
      // Only undo and redo come down to patches, and they are silent.
      return undefined;
    case 'describeModule':
    case 'dissolveModule':
      // Done in the modules panel, away from the world.
      return undefined;
  }
}

function interactionSound(block: Block): CellSound | undefined {
  switch (block.type) {
    case 'lever':
      return { sound: block.on ? 'leverOn' : 'leverOff', pitch: 1 };
    case 'button':
      return { sound: 'buttonPress', pitch: 1 };
    case 'delayer':
      return { sound: 'delayer', pitch: DELAY_STEP_PITCH ** (block.line.length - 1) };
    default:
      return undefined;
  }
}

/** The sound a circuit makes by itself when a block changes on a tick, if any. */
export function changeSound({ before, after }: BlockChange): SoundName | undefined {
  if (before.type === 'torch' && after.type === 'torch' && before.lit !== after.lit) {
    return after.lit ? 'torchOn' : 'torchOff';
  }
  if (before.type === 'piston' && after.type === 'piston' && before.extended !== after.extended) {
    return after.extended ? 'pistonOut' : 'pistonIn';
  }
  if (before.type === 'button' && after.type === 'button' && before.remaining > after.remaining) {
    return after.remaining === 0 ? 'buttonRelease' : undefined;
  }
  return undefined;
}

/** Zoomed out to this cell size (25%) or further, circuits are silent. */
const SILENT_CELL_SIZE = 8;

/**
 * Circuit sounds fade out smoothly as the view zooms out, from full volume at the closest zoom
 * to silence at 25%, evenly per zoom step (the zoom is multiplicative, so this goes by its
 * logarithm), since a far view shows too much to listen to.
 */
export function zoomGain(cellSize: number): number {
  const t = Math.log(cellSize / SILENT_CELL_SIZE) / Math.log(MAX_CELL_SIZE / SILENT_CELL_SIZE);
  return Math.max(0, Math.min(1, t));
}

export function crowdGain(count: number): number {
  return Math.min(MAX_CROWD_GAIN, 1 + CROWD_GAIN_PER_DOUBLING * Math.log2(count));
}

/** Stereo position of a point on a screen `width` wide. */
export function stereoPan(screenX: number, width: number): number {
  if (width <= 0) return 0;
  return Math.max(-1, Math.min(1, (screenX / width) * 2 - 1)) * STEREO_WIDTH;
}

/** One sound for all the blocks that made it in a frame. */
export interface GatheredSound {
  readonly sound: SoundName;
  readonly count: number;
  /** The middle of the blocks that made it, in cells. */
  readonly x: number;
}

/**
 * Collects the sounds of a circuit over the ticks of one frame, only from the blocks in view,
 * so a busy circuit plays each kind of sound once per frame instead of once per block.
 */
export class CircuitSounds {
  private readonly gathered = new Map<SoundName, { count: number; sumX: number }>();

  gather(changes: readonly BlockChange[], view: CellRect): void {
    for (const change of changes) {
      const { x, y } = change;
      if (x < view.minX || x > view.maxX || y < view.minY || y > view.maxY) continue;
      const sound = changeSound(change);
      if (!sound) continue;
      const entry = this.gathered.get(sound) ?? { count: 0, sumX: 0 };
      entry.count++;
      entry.sumX += x + 0.5;
      this.gathered.set(sound, entry);
    }
  }

  /** The sounds gathered since the last call. */
  take(): GatheredSound[] {
    const sounds = [...this.gathered].map(([sound, { count, sumX }]) => ({
      sound,
      count,
      x: sumX / count,
    }));
    this.gathered.clear();
    return sounds;
  }
}
