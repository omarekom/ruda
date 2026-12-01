import {
  contentBounds,
  History,
  instanceAt,
  placementsOf,
  rotatedSize,
  isCellCommand,
  isInteractive,
  sourceAt,
  type Block,
  type Command,
  type ReadonlyWorld,
  type Rect,
  type Refusal,
  type Simulation,
} from '@ruda/core';
import type { SoundOutput } from '../audio/soundEngine';
import { KeyboardInput } from '../input/keyboard';
import { PointerInput } from '../input/pointer';
import { Camera, DEFAULT_CELL_SIZE } from '../renderer/camera';
import { crossfade } from '../renderer/crossfade';
import { labelFontPx, labelPlate, MIN_LABEL_CELL_SIZE } from '../renderer/labels';
import { Renderer } from '../renderer/renderer';
import type { PowerState } from '../renderer/lighting';
import type { Skin } from '../renderer/skins/skin';
import { CircuitSounds, commandSound, crowdGain, stereoPan, zoomGain } from './gameSounds';
import { AreaTool } from './areaTool';
import { rotateHeld, selectSlot, type AreaCommandName, type HotbarState } from './hotbar';
import { MAX_SPEED, TickLoop } from './tickLoop';

const PAN_SPEED_PX_PER_S = 700;
/** How long the copies of a module flash when they are shown. */
const BLINK_MS = 1600;
const BLINK_PERIOD_MS = 400;
/** Room left around a module and its copies when they are shown. */
const SHOW_MARGIN_PX = 80;
/**
 * After a double-click jumps to a template, edits wait this long, so a click that was still on
 * its way does not land in the template.
 */
const JUMP_EDIT_PAUSE_MS = 500;

/** What the game tells its screen. */
export interface GameEvents {
  /** After every command that changed the world. */
  readonly edit: () => void;
  /** The player asked to write a new label in the cell or to edit the one starting there. */
  readonly editLabel: (x: number, y: number, text: string) => void;
  /** A player command could not be done, and why. */
  readonly refused: (refusal: Refusal) => void;
  /** A short confirmation to flash, as an i18n key and its values. */
  readonly notify: (key: string, values: Readonly<Record<string, number>>) => void;
  /** A short warning to flash, as an i18n key, when a command cannot be used right now. */
  readonly warn: (key: string) => void;
}

/** Why a command of the action bar cannot be used right now, as an i18n key. */
const UNAVAILABLE: Readonly<Record<AreaCommandName, string>> = {
  copy: 'game.area.nothingSelected',
  cut: 'game.area.nothingSelected',
  module: 'game.area.nothingSelected',
  rotate: 'game.area.nothingSelected',
  delete: 'game.area.nothingSelected',
  paste: 'game.area.clipboardEmpty',
};

/** Where the label editor sits on the screen (CSS px), to cover the label it edits. */
export interface LabelPlacement {
  readonly left: number;
  readonly top: number;
  readonly height: number;
  readonly fontPx: number;
}

/** Wires the simulation to the canvas: real-time ticks, rendering and input. */
export class Game {
  readonly camera = new Camera();
  private readonly renderer: Renderer;
  private readonly keyboard: KeyboardInput;
  private readonly pointer: PointerInput;
  private readonly loop: TickLoop;
  private readonly resizeObserver: ResizeObserver;
  /** Kept for as long as the world is open; saving does not clear it. */
  private readonly history: History;
  private readonly circuitSounds = new CircuitSounds();
  private inputAttached = false;
  /** The cell of the label being edited, hidden from the canvas while its editor is open. */
  private editingLabel: readonly [number, number] | undefined;
  private readonly areas: AreaTool;
  /** Counts edits and ticks, so checks of the world can be cached between them. */
  private revision = 0;
  private blink: { readonly module: number; readonly until: number } | undefined;
  private cursor = '';
  /** The area Make module is waiting to make, while its name is typed. */
  private naming: Rect | undefined;
  /** The module last taken in hand, which Shift+E takes again. */
  private lastModule: number | undefined;
  /** The select cursor (Q): the next left press starts a selection, as with Shift held. */
  private selectArmed = false;
  /** Until when (performance.now) edits are ignored, after jumping to a template. */
  private editsPausedUntil = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly hotbar: HotbarState,
    private readonly simulation: Simulation,
    skin: Skin,
    private readonly events: GameEvents,
    private readonly sound: SoundOutput,
  ) {
    this.renderer = new Renderer(canvas, this.camera, skin);
    this.history = new History(simulation);
    this.areas = new AreaTool({
      world: simulation.blocks,
      hotbar,
      revision: () => this.revision,
      check: (command) => simulation.check(command),
      refuse: (refusal) => this.events.refused(refusal),
      execute: (command) => this.execute(command),
      nameModule: (area) => this.nameModule(area),
      notify: (key, values) => this.events.notify(key, values),
      cellSize: () => this.camera.cellSize,
      viewCenter: () => this.camera.center,
      shiftHeld: () => this.selectsFresh,
    });
    this.pointer = new PointerInput(canvas, this.camera, hotbar, {
      execute: (command) => this.execute(command),
      isInteractiveAt: (x, y) => {
        const block = this.simulation.blocks.get(x, y);
        return block !== undefined && isInteractive(block);
      },
      openTemplateAt: (x, y) => this.openTemplateAt(x, y),
      destroyAt: (sx, sy) => this.destroyAt(sx, sy),
      editLabelAt: (sx, sy) => this.requestLabelEdit(sx, sy),
      selecting: () => this.areaInput,
      selectArmed: () => this.selectArmed,
      areaPress: (wx, wy, fresh) => {
        // Once a selection is started, the select cursor has done its job.
        if (fresh) this.selectArmed = false;
        this.areas.press(wx, wy, fresh);
      },
      areaDrag: (x, y) => this.areas.dragTo(x, y),
      areaRelease: () => this.areas.release(),
      areaInterrupt: () => this.areas.interrupt(),
      areaCancel: () => this.areas.cancel(),
    });
    this.keyboard = new KeyboardInput({
      zoomBy: (factor) => {
        const [width, height] = this.camera.viewSize;
        this.camera.zoomAt(width / 2, height / 2, factor);
      },
      primary: () => this.pointer.primaryClick(this.selectsFresh),
      secondary: () => {
        if (this.areaInput) this.runAreaCommand('delete');
        else this.pointer.secondary();
      },
      editLabel: () => {
        const cursor = this.pointer.cursorPosition;
        if (cursor) this.requestLabelEdit(...cursor);
      },
      slot: (index) => this.chooseSlot(index),
      rotate: () => {
        if (this.areaInput) this.areas.rotate();
        else rotateHeld(hotbar);
      },
      makeModule: () => this.runAreaCommand('module'),
      toggleSelect: () => (this.selectArmed = !this.selectArmed),
      fitAll: () => {
        if (!this.fitAll()) this.events.warn('game.view.empty');
      },
      clipboard: (action) => this.runAreaCommand(action),
    });
    this.loop = new TickLoop(
      () => this.tick(),
      (dt, tickProgress) => this.frame(dt, tickProgress),
    );
    this.resizeObserver = new ResizeObserver(() => this.renderer.resize());
    this.resizeObserver.observe(canvas);
  }

  start(): void {
    this.renderer.resize();
    this.setInputEnabled(true);
    this.loop.start();
  }

  stop(): void {
    this.loop.stop();
    this.setInputEnabled(false);
    this.resizeObserver.disconnect();
  }

  /** Turns keyboard and mouse control of the world on or off, e.g. while a menu is open. */
  setInputEnabled(enabled: boolean): void {
    if (enabled === this.inputAttached) return;
    this.inputAttached = enabled;
    if (enabled) {
      this.keyboard.attach();
      this.pointer.attach();
    } else {
      this.pointer.detach();
      this.keyboard.detach();
    }
  }

  /** Switches the look, fading over from the old one. */
  setSkin(skin: Skin): void {
    if (skin === this.renderer.skin) return;
    crossfade(this.canvas);
    this.renderer.skin = skin;
  }

  get blocks(): ReadonlyWorld {
    return this.simulation.blocks;
  }

  /** Derived power, for showing what is lit or powered. */
  get power(): PowerState {
    return this.simulation;
  }

  get tickCount(): number {
    return this.simulation.tickCount;
  }

  get paused(): boolean {
    return this.loop.paused;
  }

  set paused(paused: boolean) {
    this.loop.paused = paused;
  }

  /** Ticks per second as a multiple of the normal rate. */
  get speed(): number {
    return this.loop.speed;
  }

  set speed(speed: number) {
    this.loop.speed = speed;
  }

  /** Where the hotbar's top edge lies on the canvas (CSS px); nothing is shown under it. */
  hotbarTop: number | undefined;

  /** The part of the bottom edge (left, right in canvas pixels) where edge scrolling is off. */
  set bottomEdgeGap(gap: readonly [number, number] | undefined) {
    this.pointer.bottomEdgeGap = gap;
  }

  /** Runs a single tick; meant for stepping through a paused simulation. */
  step(): void {
    this.tick();
  }

  /** The cell under the mouse cursor, if it is over the world. */
  hoveredCell(): readonly [number, number] | undefined {
    return this.pointer.overlay().hover;
  }

  /** Runs a command of the action bar, or says why it cannot be used right now. */
  runAreaCommand(command: AreaCommandName): void {
    if (this.hotbar.available[command]) this.areas.run(command);
    else this.events.warn(UNAVAILABLE[command]);
  }

  /**
   * Takes the module in hand: every click places a copy, until it is let go of (Esc, the right
   * button, or choosing a block).
   */
  holdModule(module: number): void {
    this.selectArmed = false;
    this.lastModule = module;
    this.areas.startModule(module);
  }

  /** Chooses a block in the hotbar, letting go of the selection and anything in hand. */
  chooseSlot(index: number): void {
    this.selectArmed = false;
    this.areas.reset();
    selectSlot(this.hotbar, index);
  }

  /** Whether a left press starts a new selection: Shift is held, or the select cursor is on. */
  private get selectsFresh(): boolean {
    return this.keyboard.shiftHeld || this.selectArmed;
  }

  /** The left button works on areas while one is selected or something is in hand to place. */
  private get areaInput(): boolean {
    return this.areas.selection !== undefined || this.areas.pasting;
  }

  /** Takes the module last taken in hand again; false if there is none (or it was deleted). */
  holdLastModule(): boolean {
    if (this.lastModule === undefined || !this.simulation.blocks.module(this.lastModule))
      return false;
    this.holdModule(this.lastModule);
    return true;
  }

  /**
   * Esc: turns the select cursor off, or else drops what is in hand, or else the selection;
   * false if there was nothing to let go of, so Esc can open the menu.
   */
  escape(): boolean {
    if (this.selectArmed) {
      this.selectArmed = false;
      return true;
    }
    return this.areas.cancel();
  }

  /** The selected rectangle, if any. */
  get selection(): Rect | undefined {
    return this.areas.selection;
  }

  /** The module the cell belongs to: as part of its source, or of a copy. */
  moduleAt(
    x: number,
    y: number,
  ): { readonly module: number; readonly source: boolean } | undefined {
    const instance = instanceAt(this.simulation.blocks, x, y);
    if (instance) return { module: instance.module, source: false };
    const source = sourceAt(this.simulation.blocks, x, y);
    return source && { module: source.id, source: true };
  }

  /** Dissolves the module, keeping the blocks of its source; refused while it is used. */
  dissolveModule(module: number): boolean {
    return this.execute({ kind: 'dissolveModule', module });
  }

  /** Brings the module's source (its template) into view and makes the module flash. */
  showTemplate(module: number): void {
    const source = this.simulation.blocks.module(module);
    if (!source) return;
    this.revealAbove(source);
    this.flashModule(module);
  }

  /** Brings every copy of the module into view at once, nested ones too, and makes them flash. */
  showUses(module: number): void {
    const placements = placementsOf(this.simulation.blocks, module);
    if (placements.length === 0) return;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const placement of placements) {
      const [width, height] = rotatedSize(placement.width, placement.height, placement.rotation);
      left = Math.min(left, placement.x);
      top = Math.min(top, placement.y);
      right = Math.max(right, placement.x + width);
      bottom = Math.max(bottom, placement.y + height);
    }
    this.revealAbove({ x: left, y: top, width: right - left, height: bottom - top });
    this.flashModule(module);
  }

  /**
   * A double-click on a module copy brings its template into view, to be edited there; only
   * the view changes, and edits wait a moment. Levers and buttons in a copy are used instead.
   */
  private openTemplateAt(x: number, y: number): boolean {
    const world = this.simulation.blocks;
    const instance = instanceAt(world, x, y);
    const block = world.get(x, y);
    if (!instance || (block && isInteractive(block)) || !world.module(instance.module)) {
      return false;
    }
    this.showTemplate(instance.module);
    this.editsPausedUntil = performance.now() + JUMP_EDIT_PAUSE_MS;
    return true;
  }

  /**
   * Zooms to show everything in the world at once, above the hotbar: out as far as needed, and in
   * to fill the view, but not past 100 % unless already closer. False for an empty world.
   */
  fitAll(): boolean {
    const bounds = contentBounds(this.simulation.blocks);
    if (!bounds) return false;
    this.revealAbove(bounds, Math.max(this.camera.cellSize, DEFAULT_CELL_SIZE));
    return true;
  }

  /**
   * Brings the area into view in the part of the view above the hotbar, zooming out as needed
   * and in only up to `zoomInUpTo` (a cell size; by default not at all).
   */
  private revealAbove(area: Rect, zoomInUpTo?: number): void {
    const [, viewHeight] = this.camera.viewSize;
    // The hotbar covers the bottom of the view, so what is shown stays above it.
    const underHotbar = this.hotbarTop === undefined ? 0 : viewHeight - this.hotbarTop;
    this.camera.reveal(
      area,
      {
        top: SHOW_MARGIN_PX,
        right: SHOW_MARGIN_PX,
        bottom: Math.max(SHOW_MARGIN_PX, underHotbar + SHOW_MARGIN_PX / 2),
        left: SHOW_MARGIN_PX,
      },
      zoomInUpTo,
    );
  }

  /** Renames the module: its name is the label in the top left cell of its source. */
  renameModule(module: number, name: string): boolean {
    const source = this.simulation.blocks.module(module);
    return source !== undefined && this.setLabel(source.x, source.y, name);
  }

  /** Why the module cannot be given the name (another module has it), if it cannot. */
  renameRefusal(module: number, name: string): Refusal | undefined {
    const source = this.simulation.blocks.module(module);
    return source && this.simulation.check({ kind: 'label', x: source.x, y: source.y, text: name });
  }

  /** Sets the module's description; an empty text removes it. */
  describeModule(module: number, text: string): boolean {
    return this.execute({ kind: 'describeModule', module, text });
  }

  /** Makes the module's areas flash for a moment, to show where it is used. */
  flashModule(module: number): void {
    this.blink = { module, until: performance.now() + BLINK_MS };
  }

  /** Reverses the latest edit; false if there is nothing to undo. */
  undo(): boolean {
    return this.afterHistory(this.history.undo());
  }

  /**
   * Whether the last undo or redo did nothing because the area edit it came to can no longer
   * be reversed (time went on since); that step is dropped, so the next press goes on.
   */
  get historyStopped(): boolean {
    return this.history.stoppedAtChange;
  }

  /** Whether undo has run out because older edits were dropped, not because there were none. */
  get undoLimitReached(): boolean {
    return this.history.hasForgotten;
  }

  /** Repeats the latest undone edit; false if there is nothing to redo. */
  redo(): boolean {
    return this.afterHistory(this.history.redo());
  }

  /** What an undone or redone area edit left becomes the selection. */
  private afterHistory(applied: boolean): boolean {
    const patch = this.simulation.lastPatch;
    if (applied && patch) this.areas.select(patch.to);
    return this.afterEdit(applied);
  }

  /** Sets, changes or (with an empty text) removes the label starting in a cell. */
  setLabel(x: number, y: number, text: string): boolean {
    return this.execute({ kind: 'label', x, y, text });
  }

  /**
   * Make module asks for the name first; the module is made only once it is given, with the
   * name in the area's top left cell, as one edit.
   */
  private nameModule(area: Rect): void {
    this.naming = this.labelsShown ? area : undefined;
    this.events.editLabel(area.x, area.y, this.simulation.blocks.label(area.x, area.y) ?? '');
  }

  /**
   * The label editor closed with the text (undefined if it was cancelled). The name of a new
   * module makes it; any other text becomes the label in the cell.
   */
  finishLabelEdit(x: number, y: number, text: string | undefined): void {
    const area = this.naming;
    this.naming = undefined;
    if (area && area.x === x && area.y === y) {
      // Without a name (also when given up with Esc) the refusal says why nothing was made.
      if (this.execute({ kind: 'makeModule', area, name: text ?? '' }))
        this.areas.select(undefined);
    } else if (text !== undefined) {
      this.setLabel(x, y, text);
    }
  }

  /** Hides the label in the cell while its editor is shown; undefined shows it again. */
  setEditingLabel(cell: readonly [number, number] | undefined): void {
    this.editingLabel = cell;
  }

  /** Whether labels are drawn at the current zoom; zoomed far out they are hidden. */
  get labelsShown(): boolean {
    return this.camera.cellSize >= MIN_LABEL_CELL_SIZE;
  }

  labelPlacement(x: number, y: number): LabelPlacement {
    const { left, top, height } = labelPlate(this.camera, x, y, 0);
    return { left, top, height, fontPx: labelFontPx(this.camera.cellSize) };
  }

  /** Breaks the block under a screen point, or else the label shown there. */
  private destroyAt(sx: number, sy: number): void {
    const [x, y] = this.camera.cellAt(sx, sy);
    if (this.simulation.blocks.get(x, y)) {
      this.execute({ kind: 'remove', x, y });
      return;
    }
    const label = this.renderer.labelAt(sx, sy);
    if (label) this.setLabel(...label, '');
  }

  /**
   * Edits the label at a screen point, or else starts a new one in the cell there. Labels of a
   * module's copy are locked, which is said at once instead of after typing.
   */
  private requestLabelEdit(sx: number, sy: number): void {
    const [x, y] = this.renderer.labelAt(sx, sy) ?? this.camera.cellAt(sx, sy);
    // Only a lock is known before typing; whether the text can be kept is checked once given.
    const refusal = this.simulation.check({ kind: 'label', x, y, text: '' });
    if (refusal?.reason === 'locked') this.events.refused(refusal);
    else this.events.editLabel(x, y, this.simulation.blocks.label(x, y) ?? '');
  }

  private execute(command: Command): boolean {
    if (performance.now() < this.editsPausedUntil) return false;
    const refusal = this.simulation.check(command);
    if (refusal) {
      this.events.refused(refusal);
      if (refusal.reason === 'in_use') this.flashModule(refusal.module);
      return false;
    }
    const cellAt = (): Block | undefined =>
      isCellCommand(command) ? this.simulation.blocks.get(command.x, command.y) : undefined;
    const before = cellAt();
    const applied = this.afterEdit(this.history.execute(command));
    const cellSound = applied && commandSound(command, before, cellAt());
    if (cellSound) {
      const [sx] = this.camera.worldToScreen(...commandCenter(command));
      this.sound.play(cellSound.sound, {
        pitch: cellSound.pitch,
        pan: stereoPan(sx, this.camera.viewSize[0]),
      });
    }
    return applied;
  }

  private tick(): void {
    this.simulation.step();
    this.revision++;
    // At max speed a circuit would only buzz, so it stays silent; the player's edits still sound.
    if (this.loop.speed !== MAX_SPEED) {
      this.circuitSounds.gather(this.simulation.recentChanges, this.camera.visibleCells());
    }
  }

  /** Plays what the circuit in view did during this frame's ticks. */
  private playCircuitSounds(): void {
    const gathered = this.circuitSounds.take();
    const gain = zoomGain(this.camera.cellSize);
    if (gain === 0) return;
    const width = this.camera.viewSize[0];
    for (const { sound, count, x } of gathered) {
      const [sx] = this.camera.worldToScreen(x, 0);
      this.sound.play(sound, { gain: gain * crowdGain(count), pan: stereoPan(sx, width) });
    }
  }

  private afterEdit(applied: boolean): boolean {
    if (applied) {
      this.revision++;
      this.areas.edited();
      this.renderer.invalidate();
      this.events.edit();
    }
    return applied;
  }

  /** The browser rewrites cursor values, so the last one set is remembered instead of read back. */
  private setCursor(cursor: string): void {
    if (this.cursor === cursor) return;
    this.cursor = cursor;
    this.canvas.style.cursor = cursor;
  }

  private blinkingModule(): number | undefined {
    const now = performance.now();
    if (!this.blink || now > this.blink.until) return undefined;
    return Math.floor((this.blink.until - now) / BLINK_PERIOD_MS) % 2 === 0
      ? this.blink.module
      : undefined;
  }

  private frame(dtMs: number, tickProgress: number): void {
    const [kx, ky] = this.keyboard.panDirection();
    const [ex, ey] = this.pointer.edgeScrollDirection();
    const distance = (PAN_SPEED_PX_PER_S * dtMs) / 1000;
    const dx = Math.sign(kx + ex);
    const dy = Math.sign(ky + ey);
    if (dx || dy) this.camera.panBy(dx * distance, dy * distance);
    this.playCircuitSounds();
    const pointer = this.pointer.overlay();
    const point = this.pointer.aimedPoint();
    this.areas.hover(point);
    const areaCursor = this.areas.cursorAt(point);
    this.setCursor(areaCursor ?? 'crosshair');
    const overlay = {
      ...pointer,
      // Working on areas, the mouse cursor tells what a press does, and a press builds nothing,
      // so the cell frame of building is not shown.
      hover: areaCursor === undefined ? pointer.hover : undefined,
      editingLabel: this.editingLabel,
      area: this.areas.overlay(dtMs),
      blinking: this.blinkingModule(),
    };
    this.renderer.drawIfChanged(this.simulation, overlay, tickProgress);
  }
}

/** Where a command happens, for placing its sound left or right: a cell's or an area's middle. */
function commandCenter(command: Command): [number, number] {
  switch (command.kind) {
    case 'paste':
      return [command.x + command.fragment.width / 2, command.y + command.fragment.height / 2];
    case 'removeArea':
    case 'makeModule':
      return [command.area.x + command.area.width / 2, command.area.y + command.area.height / 2];
    case 'moveArea':
      return [command.toX + command.area.width / 2, command.toY + command.area.height / 2];
    case 'patch':
    case 'describeModule':
    case 'dissolveModule':
      // Silent (see commandSound), so where they happen does not matter.
      return [0, 0];
    default:
      return [command.x + 0.5, command.y + 0.5];
  }
}
