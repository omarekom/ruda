import { Direction, isRotatable, type Block, type Command, type PlacedBlock } from '@ruda/core';
import { heldBlock, selectedType, type HotbarState } from '../game/hotbar';
import { lineCells, lineCommand } from '../game/wireLine';
import { MIN_EDIT_CELL_SIZE, type Camera } from '../renderer/camera';
import type { Overlay } from '../renderer/renderer';

const LEFT = 0;
const MIDDLE = 1;
const RIGHT = 2;
const EDGE_MARGIN_PX = 16;
const WHEEL_ZOOM_SPEED = 0.0015;
/** How far (in cells) the pointer must leave the cell centre before a drag sets the facing. */
const ROTATE_DRAG_CELLS = 0.5;
/** Holding the left button still this long writes a label instead of placing the block. */
export const LABEL_HOLD_MS = 1500;
/** The hold indicator appears only after this, so an ordinary click never flashes it. */
const HOLD_SHOWN_AFTER_MS = 300;
/** Moving the cursor further than this (CSS px) while holding makes it a drag, not a hold. */
const HOLD_SLOP_PX = 6;
/** A second left press on the same cell within this long is a double-click. */
const DOUBLE_CLICK_MS = 400;

/** What the primary and secondary actions do to the world. */
export interface PointerActions {
  /** Applies a command; false if it changed nothing. */
  readonly execute: (command: Command) => boolean;
  readonly isInteractiveAt: (x: number, y: number) => boolean;
  /** Whether the block could be placed in the cell: it is free and not locked. */
  readonly canPlaceAt: (x: number, y: number, block: Block) => boolean;
  readonly isWireAt: (x: number, y: number) => boolean;
  /** Breaks whatever is under the screen point (CSS px on the canvas). */
  readonly destroyAt: (sx: number, sy: number) => void;
  /**
   * A double-click on the cell: brings into view the template of the module copy there, if
   * that is what a double-click there does; false otherwise, and the press works as usual.
   */
  readonly openTemplateAt: (x: number, y: number) => boolean;
  /** Writes or edits the label at the screen point. */
  readonly editLabelAt: (sx: number, sy: number) => void;
  /**
   * Whether the left button works on areas instead of blocks: an area is selected or something
   * is in hand.
   */
  readonly selecting: () => boolean;
  /** Whether the next left press selects as if Shift were held (the select cursor, Q). */
  readonly selectArmed: () => boolean;
  /**
   * The left button went down on areas, or with Shift held (`fresh`, starting a new selection),
   * at a point of the world (in cells, with fractions, so the edges of a selection can be
   * grabbed).
   */
  readonly areaPress: (wx: number, wy: number, fresh: boolean) => void;
  readonly areaDrag: (wx: number, wy: number) => void;
  readonly areaRelease: () => void;
  /** The input is detached in the middle of a press on areas. */
  readonly areaInterrupt: () => void;
  /** The right button on areas: drops what is in hand or selected. */
  readonly areaCancel: () => void;
}

/** A left button held down without moving, which becomes a label once it lasts long enough. */
interface Hold {
  readonly sx: number;
  readonly sy: number;
  readonly since: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

/**
 * Mouse controls on the world canvas: the left button places (dragging sets the facing, or
 * draws a line of wire) or interacts with a block (lever, button, delayer), the right button breaks, the middle button
 * pans, the wheel zooms. Holding the left button still writes a label. With Shift held the
 * left button selects areas instead, and while one is selected or something is in hand it
 * moves, resizes and places them. The keyboard aliases (Space, Delete) click at the cursor.
 * Fingers and pens are left to TouchInput.
 */
export class PointerInput {
  private cursor: [number, number] | undefined;
  private placing: { readonly x: number; readonly y: number } | undefined;
  private panning = false;
  /** The left button is down on areas. */
  private selecting = false;
  private hold: Hold | undefined;
  /** The last left press on blocks, to tell a double-click. */
  private lastPress: { readonly x: number; readonly y: number; readonly at: number } | undefined;
  /** Detached, e.g. while a menu is open, the view must not scroll from the edges. */
  private attached = false;
  /**
   * The span (left, right in canvas pixels) of the bottom edge that does not scroll, because
   * the hotbar is there and the cursor often slips past it.
   */
  bottomEdgeGap: readonly [number, number] | undefined;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly hotbar: HotbarState,
    private readonly actions: PointerActions,
  ) {}

  attach(): void {
    this.attached = true;
    const { canvas } = this;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', preventDefault);
    canvas.addEventListener('auxclick', preventDefault);
  }

  detach(): void {
    const { canvas } = this;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', preventDefault);
    canvas.removeEventListener('auxclick', preventDefault);
    // The cursor is kept, so its keys work again at once, but a press in progress is dropped.
    this.placing = undefined;
    if (this.selecting) this.actions.areaInterrupt();
    this.selecting = false;
    this.cancelHold();
    this.panning = false;
    this.attached = false;
  }

  /** Where the cursor is on the canvas (CSS px), if it is over it. */
  get cursorPosition(): readonly [number, number] | undefined {
    return this.cursor;
  }

  /** The cell the cursor aims at, unless the view is zoomed out too far to aim. */
  private focusedCell(): [number, number] | undefined {
    if (!this.cursor || this.camera.cellSize < MIN_EDIT_CELL_SIZE) return undefined;
    return this.camera.cellAt(...this.cursor);
  }

  /** The point of the world the cursor aims at (in cells, with fractions), if it can aim. */
  aimedPoint(): [number, number] | undefined {
    if (!this.cursor || this.camera.cellSize < MIN_EDIT_CELL_SIZE) return undefined;
    return this.camera.screenToWorld(...this.cursor);
  }

  overlay(): Overlay {
    return { hover: this.focusedCell(), ghosts: this.ghosts(), hold: this.holdShown() };
  }

  /** The held block where releasing the button places it: in the pressed cell, or a line. */
  private ghosts(): PlacedBlock[] {
    if (!this.placing) return [];
    const block = heldBlock(this.hotbar);
    const line = this.line();
    if (!line) return [[this.placing.x, this.placing.y, block]];
    return line.map(([x, y]) => [x, y, block]);
  }

  /**
   * With a wire in hand, dragging out of the pressed cell draws a straight line of wire up to
   * the cursor's row or column; undefined while the cursor is in the pressed cell.
   */
  private line(): (readonly [number, number])[] | undefined {
    const cell = this.focusedCell();
    if (!this.placing || !cell || selectedType(this.hotbar) !== 'wire') return undefined;
    const { x, y } = this.placing;
    if (cell[0] === x && cell[1] === y) return undefined;
    const block = heldBlock(this.hotbar);
    const canPlace = (cx: number, cy: number): boolean => this.actions.canPlaceAt(cx, cy, block);
    return lineCells([x, y], cell, canPlace, this.actions.isWireAt);
  }

  /** How far the hold has come (0–1) and where, once it has lasted long enough to show. */
  private holdShown(): Overlay['hold'] {
    if (!this.hold) return undefined;
    const elapsed = performance.now() - this.hold.since - HOLD_SHOWN_AFTER_MS;
    if (elapsed < 0) return undefined;
    const progress = Math.min(1, elapsed / (LABEL_HOLD_MS - HOLD_SHOWN_AFTER_MS));
    return { sx: this.hold.sx, sy: this.hold.sy, progress };
  }

  private startHold(sx: number, sy: number): void {
    this.cancelHold();
    const timer = setTimeout(() => {
      this.hold = undefined;
      // The press became a label, so the block is not placed when the button comes up.
      this.placing = undefined;
      this.actions.editLabelAt(sx, sy);
    }, LABEL_HOLD_MS);
    this.hold = { sx, sy, since: performance.now(), timer };
  }

  private cancelHold(): void {
    if (this.hold) clearTimeout(this.hold.timer);
    this.hold = undefined;
  }

  /**
   * Pan direction from the cursor touching a screen edge. The cursor is unknown while it
   * is outside the canvas (over the hotbar or outside the window), so nothing scrolls then,
   * nor while the pointer is detached.
   */
  edgeScrollDirection(): [number, number] {
    if (!this.cursor || this.panning || !this.attached) return [0, 0];
    const { clientWidth, clientHeight } = this.canvas;
    return edgeScroll(this.cursor, clientWidth, clientHeight, this.bottomEdgeGap);
  }

  /**
   * Starts the primary action at the cursor: interacts with a block that can be used, or
   * shows the ghost of the held block, which is placed on `endPrimary`.
   */
  private beginPrimary(): void {
    const cell = this.focusedCell();
    if (!cell) return;
    const [x, y] = cell;
    if (this.actions.isInteractiveAt(x, y)) this.actions.execute({ kind: 'interact', x, y });
    else this.placing = { x, y };
  }

  /** Places the block (or the line of wire) whose ghost `beginPrimary` showed. */
  private endPrimary(): void {
    if (!this.placing) return;
    // Zoomed out too far while the button was down, the ghost is dropped, not placed.
    const command = this.focusedCell() && this.placeCommand();
    this.placing = undefined;
    if (command) this.actions.execute(command);
  }

  private placeCommand(): Command | undefined {
    if (!this.placing) return undefined;
    const block = heldBlock(this.hotbar);
    const line = this.line();
    return line ? lineCommand(line, block) : { kind: 'place', ...this.placing, block };
  }

  /**
   * The primary action at the cursor as one click (with Shift, selecting the cell): uses the
   * block there or places the held one, or works on areas.
   */
  primaryClick(shift: boolean): void {
    if (this.placing || this.selecting) return;
    if (shift || this.actions.selecting()) {
      const point = this.aimedPoint();
      if (!point) return;
      this.actions.areaPress(...point, shift);
      this.actions.areaRelease();
      return;
    }
    this.beginPrimary();
    this.endPrimary();
  }

  /** The secondary action at the cursor: breaks what is there, or lets go of an area. */
  secondary(): void {
    if (this.actions.selecting()) this.actions.areaCancel();
    else if (this.cursor && this.focusedCell()) this.actions.destroyAt(...this.cursor);
  }

  /** Starts working on areas at the cursor; false if the cursor aims at no cell. */
  private beginArea(fresh: boolean): boolean {
    const point = this.aimedPoint();
    if (!point) return false;
    this.selecting = true;
    this.actions.areaPress(...point, fresh);
    return true;
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    this.cursor = [event.offsetX, event.offsetY];
    const fresh = event.shiftKey || this.actions.selectArmed();
    if (event.button === LEFT && (fresh || this.actions.selecting())) {
      if (!this.beginArea(fresh)) return;
    } else if (event.button === LEFT) {
      if (this.doubleClicked(event.timeStamp)) return;
      this.beginPrimary();
      if (this.placing) this.startHold(event.offsetX, event.offsetY);
    } else if (event.button === RIGHT) {
      this.secondary();
    } else if (event.button === MIDDLE) {
      event.preventDefault();
      this.panning = true;
    } else {
      return;
    }
    this.canvas.setPointerCapture(event.pointerId);
  };

  /** Whether this left press makes a double-click that was taken care of. */
  private doubleClicked(at: number): boolean {
    const cell = this.focusedCell();
    const last = this.lastPress;
    this.lastPress = cell && { x: cell[0], y: cell[1], at };
    if (!cell || !last || at - last.at > DOUBLE_CLICK_MS) return false;
    if (last.x !== cell[0] || last.y !== cell[1]) return false;
    // A third press is a new click, not another double-click.
    this.lastPress = undefined;
    return this.actions.openTemplateAt(...cell);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    const previous = this.cursor;
    this.cursor = [event.offsetX, event.offsetY];
    if (this.panning && previous) {
      this.camera.panBy(previous[0] - event.offsetX, previous[1] - event.offsetY);
    }
    if (this.hold) {
      const moved = Math.hypot(event.offsetX - this.hold.sx, event.offsetY - this.hold.sy);
      if (moved > HOLD_SLOP_PX) this.cancelHold();
    }
    if (this.placing) this.rotateTowardCursor(this.placing.x, this.placing.y);
    const point = this.aimedPoint();
    if (this.selecting && point) this.actions.areaDrag(...point);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    if (event.button === LEFT && this.selecting) {
      this.selecting = false;
      this.actions.areaRelease();
    } else if (event.button === LEFT) {
      this.cancelHold();
      this.endPrimary();
    } else if (event.button === MIDDLE) {
      this.panning = false;
    }
  };

  private readonly onPointerLeave = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    this.cursor = undefined;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.camera.zoomAt(event.offsetX, event.offsetY, Math.exp(-event.deltaY * WHEEL_ZOOM_SPEED));
  };

  private rotateTowardCursor(x: number, y: number): void {
    if (!this.cursor || !isRotatable(selectedType(this.hotbar))) return;
    const [centerX, centerY] = this.camera.worldToScreen(x + 0.5, y + 0.5);
    const dx = this.cursor[0] - centerX;
    const dy = this.cursor[1] - centerY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.camera.cellSize * ROTATE_DRAG_CELLS) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      this.hotbar.facing = dx > 0 ? Direction.East : Direction.West;
    } else {
      this.hotbar.facing = dy > 0 ? Direction.South : Direction.North;
    }
  }
}

function edge(position: number, length: number): number {
  if (position < EDGE_MARGIN_PX) return -1;
  if (position > length - EDGE_MARGIN_PX) return 1;
  return 0;
}

/**
 * Pan direction for a cursor at `cursor` on a canvas of the given size: towards each screen
 * edge it touches, except along `bottomGap` of the bottom edge.
 */
export function edgeScroll(
  [x, y]: readonly [number, number],
  width: number,
  height: number,
  bottomGap: readonly [number, number] | undefined,
): [number, number] {
  const vertical = edge(y, height);
  const inGap = bottomGap !== undefined && x >= bottomGap[0] && x <= bottomGap[1];
  return [edge(x, width), vertical === 1 && inGap ? 0 : vertical];
}

function preventDefault(event: Event): void {
  event.preventDefault();
}
