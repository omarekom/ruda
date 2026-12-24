import { Axis, type Block, type Direction } from '@ruda/core';
import {
  buttonTexture,
  crossingTexture,
  delayerLineKey,
  delayerTexture,
  dustArmTexture,
  dustCenterTexture,
  lampTexture,
  leverTexture,
  PALETTE,
  PLATE_ROWS,
  pistonHeadTexture,
  pistonTexture,
  powerBlockTexture,
  ROD_LEAD,
  ROD_WIDTH,
  ROD_X,
  stoneTexture,
  torchTexture,
  VARIANTS,
} from './blockTextures';
import { faceToward, wireArms } from './shapes';
import type { Look, LookTable, Skin } from './skin';
import {
  averagePixel,
  deviceScale,
  drawTexture,
  patternOf,
  TEXTURE_SIZE,
  textureForSize,
} from './texture';

/**
 * How a skin finishes blocks that stand up from the floor (stone, power blocks, lamps,
 * pistons): given the texture of the block's top, already turned the way it faces, it returns
 * the finished texture, e.g. with an outline. It is called once per texture and facing, and
 * the result is kept, so drawing such a block stays a single image.
 */
export type FinishSolid = (top: HTMLCanvasElement) => HTMLCanvasElement;

const SOLID_TYPES: ReadonlySet<Block['type']> = new Set(['stone', 'power_block', 'lamp', 'piston']);

export function isSolid(block: Block): boolean {
  return SOLID_TYPES.has(block.type);
}

const variantOf = (seed: number): number => (seed >>> 0) % VARIANTS;

const turned = new WeakMap<HTMLCanvasElement, Map<Direction, HTMLCanvasElement>>();

/** The texture turned from north to `facing`, at its own resolution; painted once. */
function turnedTexture(texture: HTMLCanvasElement, facing: Direction): HTMLCanvasElement {
  let byFacing = turned.get(texture);
  if (!byFacing) {
    byFacing = new Map();
    turned.set(texture, byFacing);
  }
  let image = byFacing.get(facing);
  if (!image) {
    image = document.createElement('canvas');
    image.width = texture.width;
    image.height = texture.height;
    const g = image.getContext('2d');
    if (g) {
      faceToward(g, facing, texture.width);
      g.drawImage(texture, 0, 0);
    }
    byFacing.set(facing, image);
  }
  return image;
}

/** Draws a north-facing texture turned towards `facing`. */
function facingTexture(
  g: CanvasRenderingContext2D,
  texture: HTMLCanvasElement,
  facing: Direction,
  s: number,
): void {
  g.save();
  faceToward(g, facing, s);
  drawTexture(g, texture, s);
  g.restore();
}

/**
 * The rod behind a head that is `reach` (0–1) of a cell out, in a north-facing frame. It
 * runs back from the plate into the piston's groove and may leave the head's cell, so heads
 * are drawn after the pistons.
 */
function drawRod(g: CanvasRenderingContext2D, s: number, reach: number): void {
  const unit = s / TEXTURE_SIZE;
  const length = (ROD_LEAD + reach * TEXTURE_SIZE) * unit;
  g.fillStyle = PALETTE.rod;
  g.fillRect(ROD_X * unit, PLATE_ROWS * unit, ROD_WIDTH * unit, length);
  g.fillStyle = PALETTE.rodShade;
  g.fillRect((ROD_X + ROD_WIDTH - 1) * unit, PLATE_ROWS * unit, unit, length);
}

/** Block looks built from the shared 16×16 textures; skins choose how solid blocks look. */
export function texturedLooks(finishSolid: FinishSolid): LookTable {
  const finished = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
  const solid = (g: CanvasRenderingContext2D, top: HTMLCanvasElement, s: number): void => {
    let image = finished.get(top);
    if (!image) {
      image = finishSolid(top);
      finished.set(top, image);
    }
    drawTexture(g, image, s);
  };

  const wire: Look<'wire'> = (g, _block, s, { attached, powered }) => {
    const on = powered[Axis.Horizontal] ?? false;
    const arms = wireArms(attached);
    const arm = dustArmTexture(`${on}-${arms.length < 0.5 ? 'short' : 'full'}`);
    for (const side of arms.sides) facingTexture(g, arm, side, s);
    drawTexture(g, dustCenterTexture(on), s);
  };

  return {
    stone: (g, _block, s, _appearance, seed) => solid(g, stoneTexture(variantOf(seed)), s),
    power_block: (g, _block, s, _appearance, seed) =>
      solid(g, powerBlockTexture(variantOf(seed)), s),
    lamp: (g, _block, s, { lit }) => solid(g, lampTexture(lit), s),
    piston: (g, block, s, { reach = block.extended ? 1 : 0 }) =>
      solid(g, turnedTexture(pistonTexture(reach === 0), block.facing), s),
    piston_head: (g, block, s, { reach = 1 }) => {
      g.save();
      faceToward(g, block.facing, s);
      drawTexture(g, pistonHeadTexture(), s);
      drawRod(g, s, reach);
      g.restore();
    },
    wire,
    crossing: (g, _block, s, { powered }) => {
      const horizontal = powered[Axis.Horizontal] ?? false;
      const vertical = powered[Axis.Vertical] ?? false;
      drawTexture(g, crossingTexture(`${horizontal}-${vertical}`), s);
    },
    lever: (g, block, s) => drawTexture(g, leverTexture(block.on), s),
    torch: (g, block, s) => facingTexture(g, torchTexture(block.lit), block.facing, s),
    delayer: (g, block, s) =>
      facingTexture(g, delayerTexture(delayerLineKey(block.line)), block.facing, s),
    button: (g, block, s) => drawTexture(g, buttonTexture(block.remaining > 0), s),
  };
}

/**
 * Between these cell sizes (in device pixels) the floor's slab pattern fades into its average
 * colour, so far out the floor is plain instead of a fine grid.
 */
const FLOOR_DETAIL_FULL_PX = 18;
const FLOOR_DETAIL_GONE_PX = 6;

/** A `drawFloor` that repeats a floor tile, aligned with the world's cells. */
export function tiledFloor(
  tile: () => HTMLCanvasElement,
  background: string,
): NonNullable<Skin['drawFloor']> {
  return (g, cellSize, [ox, oy], width, height) => {
    const texture = tile();
    const scale = deviceScale();
    const tileSize = (cellSize * texture.width) / TEXTURE_SIZE;
    const { image, next } = textureForSize(texture, tileSize * scale);
    g.imageSmoothingEnabled = true;
    fillWithTile(g, image, tileSize, ox, oy, width, height, background);
    // Blending towards the next mipmap level keeps the floor from popping as levels change.
    if (next) {
      g.globalAlpha = next.weight;
      fillWithTile(g, next.image, tileSize, ox, oy, width, height, background);
      g.globalAlpha = 1;
    }

    const plain =
      (FLOOR_DETAIL_FULL_PX - cellSize * scale) / (FLOOR_DETAIL_FULL_PX - FLOOR_DETAIL_GONE_PX);
    if (plain <= 0) return;
    g.globalAlpha = Math.min(1, plain);
    g.drawImage(averagePixel(texture), 0, 0, width, height);
    g.globalAlpha = 1;
  };
}

/**
 * Fills the view with the tile, its corner at (ox, oy). The context is moved and scaled rather
 * than the shared pattern: Safari can take a reused pattern whose own transform has changed
 * for the one it drew last, and leave an empty floor standing still while the view moves.
 */
function fillWithTile(
  g: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  tileSize: number,
  ox: number,
  oy: number,
  width: number,
  height: number,
  background: string,
): void {
  const pattern = patternOf(g, image);
  if (!pattern) {
    g.fillStyle = background;
    g.fillRect(0, 0, width, height);
    return;
  }
  const scale = tileSize / image.width;
  g.save();
  g.translate(ox, oy);
  g.scale(scale, scale);
  g.fillStyle = pattern;
  g.fillRect(-ox / scale, -oy / scale, width / scale, height / scale);
  g.restore();
}
