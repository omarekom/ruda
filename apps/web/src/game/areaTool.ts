import {
  addRotations,
  copyArea,
  instanceRect,
  MAX_AREA_SIZE,
  moduleFragment,
  rectsOverlap,
  rectContains,
  rotateFragment,
  type Command,
  type Fragment,
  type ReadonlyWorld,
  type Rect,
  type Refusal,
  type Rotation,
} from '@ruda/core';
import { PLACE_CURSOR, SELECT_CURSOR } from '../input/cursors';
import type { Edges } from '../renderer/areas';
import type { AreaOverlay } from '../renderer/renderer';
import { clipboardFor, copyToClipboard } from './clipboard';
import type { AreaCommandName, HotbarState } from './hotbar';
import { SmoothRect } from './smoothRect';

/** What the area tool needs from the game. */
export interface AreaHost {
  readonly world: ReadonlyWorld;
  readonly hotbar: HotbarState;
  /** Changes whenever the world may have changed: every tick and every edit. */
  revision(): number;
  check(command: Command): Refusal | undefined;
  /** Tells the player why something cannot be done. */
  refuse(refusal: Refusal): void;
  /** Runs a player command, reporting why it was refused; false if it changed nothing. */
  execute(command: Command): boolean;
  /** Asks for the name of a new module in the area's top left cell, then makes it. */
  nameModule(area: Rect): void;
  /** Flashes a short confirmation, e.g. after copying. */
  notify(key: string, values: Readonly<Record<string, number>>): void;
  /** How large a cell is on screen (CSS px), for grabbing edges at the same size at every zoom. */
  cellSize(): number;
  /** The middle of the view, in cells, where a paste starts while the cursor is off the world. */
  viewCenter(): readonly [number, number];
  /** Whether Shift is held, so a press would start a new selection. */
  shiftHeld(): boolean;
  /**
   * Whether a finger points: edges are grabbed from further away, and what is in hand waits in
   * the middle of the view for the Place button instead of following a cursor.
   */
  touch(): boolean;
}

/** How close (CSS px) the cursor must be to an edge of the selection to grab it. */
const EDGE_GRAB_PX = 12;
/** A fingertip is broad and covers what it aims at, so it may be further from an edge. */
const TOUCH_EDGE_GRAB_PX = 28;
/** How long a handle takes to grow when the cursor comes onto it. */
const HANDLE_GROW_MS = 120;

function easeOut(t: number): number {
  return 1 - (1 - t) ** 3;
}

/** At most this share of a cell is an edge, so small cells can still be grabbed to move. */
const MAX_EDGE_CELLS = 0.35;
const TOUCH_MAX_EDGE_CELLS = 0.45;

type Drag =
  | { readonly kind: 'select'; readonly anchor: readonly [number, number] }
  | { readonly kind: 'resize'; readonly from: Rect; readonly edges: Edges }
  | {
      readonly kind: 'move';
      readonly from: Rect;
      readonly fragment: Fragment;
      readonly grab: readonly [number, number];
    };

/** A fragment following the cursor, to be placed with a click. */
interface Paste {
  readonly fragment: Fragment;
  /** A pasted area is selected once placed, to adjust it; a placed module instance is not. */
  readonly selectPlaced: boolean;
  /** The module in hand, if it is one, and how far it is turned. */
  readonly module?: number;
  readonly rotation: Rotation;
}

/**
 * Working on areas: selecting rectangles (Shift + drag), resizing them by their edges and
 * corners, moving them by dragging, placing what is in hand, and the commands on them (copy,
 * cut, paste, rotate, make module, delete). Every change goes to the world as a command.
 */
export class AreaTool {
  private selected: Rect | undefined;
  private drag: Drag | undefined;
  private paste: Paste | undefined;
  /** Where the cursor points, in cells with fractions, while it is over the world. */
  private point: readonly [number, number] | undefined;
  /** Where the selection and the ghost are drawn, gliding after where they are. */
  private readonly shownSelection = new SmoothRect();
  private readonly shownGhost = new SmoothRect();
  private readonly shownHover = new SmoothRect();
  /** How far the handle under the cursor has grown, 0–1. */
  private handleGlow = 0;
  /** The last fit check of the ghost, so it runs only when the ghost moves. */
  private fitCache:
    { readonly key: string; readonly fragment: Fragment; readonly fits: boolean } | undefined;

  constructor(private readonly host: AreaHost) {
    this.refresh();
  }

  get selection(): Rect | undefined {
    return this.selected;
  }

  /** Whether a paste or a module follows the cursor. */
  get pasting(): boolean {
    return this.paste !== undefined;
  }

  /** Whether a module is in hand, which stays there for placing copy after copy. */
  get holdingModule(): boolean {
    return this.paste !== undefined && !this.paste.selectPlaced;
  }

  /**
   * The cursor moved to a point of the world, or off it. Called every frame, so a drag keeps
   * following the cursor while the view scrolls under it.
   */
  hover(point: readonly [number, number] | undefined): void {
    if (point && this.drag) this.dragTo(...point);
    else this.point = point;
  }

  /**
   * The left button went down at a point of the world, with Shift held (`fresh`) or not. Shift
   * starts a new selection anywhere; without it, the selection is resized or moved, and a press
   * outside it only lets go of it.
   */
  press(wx: number, wy: number, fresh: boolean): void {
    this.point = [wx, wy];
    const [x, y] = cellOf(this.point);
    if (this.paste) {
      this.placePaste();
      return;
    }
    const selection = this.selected;
    const edges = this.edgesAt(wx, wy);
    if (fresh) {
      this.drag = { kind: 'select', anchor: [x, y] };
      this.setSelection(this.wholeInstances({ x, y, width: 1, height: 1 }));
    } else if (selection && edges) {
      this.drag = { kind: 'resize', from: selection, edges };
    } else if (selection && rectContains(selection, x, y)) {
      const fragment = copyArea(this.host.world, selection);
      this.drag = { kind: 'move', from: selection, fragment, grab: [x, y] };
    } else {
      this.setSelection(undefined);
    }
  }

  /** The cursor moved to a point while the left button is down. */
  dragTo(wx: number, wy: number): void {
    this.point = [wx, wy];
    const { drag } = this;
    if (drag?.kind === 'select') {
      this.setSelection(this.wholeInstances(spanning(drag.anchor, cellOf(this.point))));
    } else if (drag?.kind === 'resize') this.setSelection(resized(drag.from, drag.edges, wx, wy));
  }

  /** The left button came up. */
  release(): void {
    const { drag } = this;
    this.drag = undefined;
    if (drag?.kind === 'select' || drag?.kind === 'resize') {
      if (this.selected) this.setSelection(this.grown(this.selected));
    } else if (drag?.kind === 'move' && this.point) {
      const [x, y] = cellOf(this.point);
      const [dx, dy] = [x - drag.grab[0], y - drag.grab[1]];
      if (dx === 0 && dy === 0) return;
      const area = drag.from;
      const command: Command = {
        kind: 'moveArea',
        area,
        toX: area.x + dx,
        toY: area.y + dy,
        rotation: 0,
      };
      if (this.apply(command)) this.setSelection({ ...area, x: area.x + dx, y: area.y + dy });
    }
  }

  /**
   * The mouse cursor that tells what pressing the button would do at the point; undefined when
   * a press would build, as nothing is selected or in hand and Shift is not held.
   */
  cursorAt(point: readonly [number, number] | undefined): string | undefined {
    const drag = this.drag;
    if (drag?.kind === 'move') return 'grabbing';
    if (this.paste) return PLACE_CURSOR;
    if (drag?.kind === 'select' || this.host.shiftHeld()) return SELECT_CURSOR;
    const edges = drag?.kind === 'resize' ? drag.edges : point && this.edgesAt(...point);
    if (edges) return resizeCursor(edges);
    if (this.overSelection(point)) return 'grab';
    // Outside the selection a click only lets go of it, so the cursor is a plain arrow, not
    // the crosshair that builds.
    return this.selected ? 'default' : undefined;
  }

  /** Whether a press at the point works on the selection: grabs an edge or the whole of it. */
  grabs(wx: number, wy: number): boolean {
    return this.edgesAt(wx, wy) !== undefined || this.overSelection([wx, wy]);
  }

  /** Whether the point is inside the selection, where a press grabs it to move it. */
  private overSelection(point: readonly [number, number] | undefined): boolean {
    return !!point && !!this.selected && rectContains(this.selected, ...cellOf(point));
  }

  /** Runs a command of the action bar. */
  run(name: AreaCommandName): void {
    switch (name) {
      case 'copy':
        if (this.copy()) this.notifySize('game.area.copied');
        break;
      case 'cut':
        if (this.cut()) this.notifySize('game.area.cut');
        break;
      case 'paste':
        this.startPaste();
        break;
      case 'rotate':
        this.rotate();
        break;
      case 'module':
        this.makeModule();
        break;
      case 'delete':
        // With a paste in hand, Delete throws it away, as R turns it.
        if (this.paste) this.cancel();
        else this.delete();
        break;
      case 'place':
        this.placePaste();
        break;
    }
  }

  /** Turns the paste in hand, or else the selection in place; false if there is neither. */
  rotate(): boolean {
    if (this.paste) {
      const { fragment, rotation } = this.paste;
      this.paste = {
        ...this.paste,
        fragment: rotateFragment(fragment, 1),
        rotation: addRotations(rotation, 1),
      };
      return true;
    }
    const area = this.selected;
    if (!area) return false;
    // About its centre, so it stays where it was. An odd difference of sides cannot be split
    // evenly; rounding toward zero both ways makes turning back undo the shift, so repeated
    // turns never wander off.
    const toX = area.x + Math.trunc((area.width - area.height) / 2);
    const toY = area.y + Math.trunc((area.height - area.width) / 2);
    if (this.apply({ kind: 'moveArea', area, toX, toY, rotation: 1 })) {
      this.setSelection({ x: toX, y: toY, width: area.height, height: area.width });
    }
    return true;
  }

  /** Takes the clipboard in hand, to place it with a click. */
  startPaste(): void {
    const fragment = clipboardFor(this.host.world);
    if (fragment) this.hold(fragment, true);
  }

  /** Takes an instance of the module in hand. */
  startModule(module: number): void {
    const fragment = moduleFragment(this.host.world, module);
    if (fragment) this.hold(fragment, false, module);
  }

  /** A module in hand, rebuilt from its source and turned as it was; undefined once it is gone. */
  private renewed(paste: Paste): Paste | undefined {
    if (paste.module === undefined) return paste;
    const fragment = moduleFragment(this.host.world, paste.module);
    return fragment && { ...paste, fragment: rotateFragment(fragment, paste.rotation) };
  }

  /**
   * The world was edited: a module in hand follows its source, so its ghost shows what a click
   * places, and is let go of once the module is gone (its making was undone).
   */
  edited(): void {
    if (this.paste) this.paste = this.renewed(this.paste);
    this.refresh();
  }

  /** Selects the area (undefined drops the selection), e.g. what an undone edit left. */
  select(area: Rect | undefined): void {
    this.drag = undefined;
    this.setSelection(area);
  }

  /** Esc: drops the paste in hand, or else the selection; false if there was neither. */
  cancel(): boolean {
    if (this.paste) {
      this.paste = undefined;
    } else if (this.selected) {
      this.setSelection(undefined);
    } else {
      return false;
    }
    this.drag = undefined;
    this.refresh();
    return true;
  }

  /**
   * The input was taken away mid-gesture (a panel opened): a selection being drawn or resized
   * is kept as it is, but a move is not done, since the player never let go of it.
   */
  interrupt(): void {
    if (this.drag?.kind === 'move') this.drag = undefined;
    else this.release();
  }

  /** Choosing a block: lets go of the selection, a drag and anything in hand. */
  reset(): void {
    this.paste = undefined;
    this.drag = undefined;
    this.setSelection(undefined);
  }

  /**
   * Runs a command on the selection; true if it went through, also when there was nothing in
   * the area to change (an empty selection still moves and turns).
   */
  private apply(command: Command): boolean {
    if (this.host.check(command)) return this.host.execute(command);
    this.host.execute(command);
    return true;
  }

  /** The edges of the selection near the point, if any; a corner gives two. */
  private edgesAt(wx: number, wy: number): Edges | undefined {
    const rect = this.selected;
    if (!rect) return undefined;
    const touch = this.host.touch();
    const reach = Math.min(
      touch ? TOUCH_MAX_EDGE_CELLS : MAX_EDGE_CELLS,
      (touch ? TOUCH_EDGE_GRAB_PX : EDGE_GRAB_PX) / this.host.cellSize(),
    );
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    const within =
      wx > rect.x - reach && wx < right + reach && wy > rect.y - reach && wy < bottom + reach;
    if (!within) return undefined;
    // In a selection one cell thin both edges are near; the nearer one is taken.
    const nearLeft = Math.abs(wx - rect.x) < reach && wx - rect.x < right - wx;
    const nearRight = Math.abs(wx - right) < reach && !nearLeft;
    const nearTop = Math.abs(wy - rect.y) < reach && wy - rect.y < bottom - wy;
    const nearBottom = Math.abs(wy - bottom) < reach && !nearTop;
    if (!nearLeft && !nearRight && !nearTop && !nearBottom) return undefined;
    return { left: nearLeft, right: nearRight, top: nearTop, bottom: nearBottom };
  }

  /** Brings the action bar and its greyed-out commands up to date. */
  refresh(): void {
    const has = this.selected !== undefined;
    this.host.hotbar.selecting = has;
    const { available } = this.host.hotbar;
    available.copy = has;
    available.cut = has;
    available.delete = has || this.paste !== undefined;
    available.module = has;
    available.rotate = has || this.paste !== undefined;
    available.paste = clipboardFor(this.host.world) !== undefined;
    available.place = this.paste !== undefined;
    this.host.hotbar.holding = this.paste && (this.paste.selectPlaced ? 'paste' : 'module');
  }

  /** What to draw this frame, `dtMs` after the last one. */
  overlay(dtMs: number): AreaOverlay | undefined {
    const ghost = this.ghost();
    // Place is greyed out where the ghost does not fit, so its button says so before a press.
    if (this.paste && ghost) this.host.hotbar.available.place = ghost.fits;
    const shownGhost = this.shownGhost.update(
      ghost && {
        x: ghost.x,
        y: ghost.y,
        width: ghost.fragment.width,
        height: ghost.fragment.height,
      },
      dtMs,
    );
    const rect = this.drag?.kind === 'move' ? undefined : this.selected;
    // While an edge or a new selection is dragged, it follows the cursor exactly; let go, it
    // glides onto the cells it snapped to. Where it takes in a module copy, it glides out to
    // the whole copy at once, also when the press is on a copy, instead of growing to it later;
    // and a new selection glides over from the old one until it is dragged beyond its first cell.
    const live = this.liveRect();
    const shown = !live
      ? this.shownSelection.update(rect, dtMs)
      : live.followsCursor
        ? this.shownSelection.jump(live.rect)
        : this.shownSelection.update(live.rect, dtMs);
    const handle = this.activeHandle();
    this.handleGlow = handle ? Math.min(1, this.handleGlow + dtMs / HANDLE_GROW_MS) : 0;
    const hover = this.shownHover.update(this.hoverTarget(), dtMs);
    if (!rect && !ghost && !hover) return undefined;
    const hot = !handle && !this.drag && !this.host.shiftHeld() && this.overSelection(this.point);
    return {
      selection: rect && shown && { rect, shown, handle, glow: easeOut(this.handleGlow), hot },
      ghost: ghost && shownGhost && { ...ghost, shownX: shownGhost.x, shownY: shownGhost.y },
      hover,
    };
  }

  /** The selection as the cursor drags it, between whole cells; undefined unless dragging. */
  private liveRect(): { readonly rect: Rect; readonly followsCursor: boolean } | undefined {
    const { drag, point } = this;
    if (!point) return undefined;
    const [wx, wy] = point;
    if (drag?.kind === 'resize') {
      return { rect: resized(drag.from, drag.edges, wx, wy, false), followsCursor: true };
    }
    if (drag?.kind !== 'select') return undefined;
    // From the cell it started in to the cursor, at least that whole cell.
    const [ax, ay] = drag.anchor;
    const left = Math.min(ax, wx);
    const top = Math.min(ay, wy);
    const span = {
      x: left,
      y: top,
      width: Math.max(ax + 1, wx) - left,
      height: Math.max(ay + 1, wy) - top,
    };
    const rect = this.wholeInstances(span);
    const dragged = span.width > 1 || span.height > 1;
    return { rect, followsCursor: dragged && rect === span };
  }

  /**
   * What Shift + click at the cursor would select, outlined while Shift is held: the cell, or a
   * whole copy of a module. Nothing while dragging or holding a paste.
   */
  private hoverTarget(): Rect | undefined {
    const idle = this.host.shiftHeld() && !this.drag && !this.paste;
    if (!this.point || !idle) return undefined;
    const [x, y] = cellOf(this.point);
    return this.wholeInstances({ x, y, width: 1, height: 1 });
  }

  /** The handle being dragged, or else the one under the cursor, to light it up. */
  private activeHandle(): Edges | undefined {
    if (this.drag?.kind === 'resize') return this.drag.edges;
    if (this.drag || this.paste || !this.point || this.host.shiftHeld()) return undefined;
    return this.edgesAt(...this.point);
  }

  private ghost(): Omit<NonNullable<AreaOverlay['ghost']>, 'shownX' | 'shownY'> | undefined {
    if (this.paste) {
      const { fragment } = this.paste;
      const [x, y] = pasteCorner(fragment, this.pasteCell());
      const fits = this.fits({ kind: 'paste', x, y, fragment }, fragment);
      return { x, y, fragment, fits, waiting: this.host.touch(), leaves: undefined };
    }
    if (!this.point) return undefined;
    const cursor = cellOf(this.point);
    if (this.drag?.kind === 'move') {
      const { from, fragment, grab } = this.drag;
      const x = from.x + cursor[0] - grab[0];
      const y = from.y + cursor[1] - grab[1];
      const moved = x !== from.x || y !== from.y;
      const command: Command = { kind: 'moveArea', area: from, toX: x, toY: y, rotation: 0 };
      const fits = !moved || this.fits(command, fragment);
      return { x, y, fragment, fits, waiting: false, leaves: from };
    }
    return undefined;
  }

  /** Whether the ghost of `fragment` can go where the command puts it; checked once per spot. */
  private fits(
    command: Command & { readonly kind: 'paste' | 'moveArea' },
    fragment: Fragment,
  ): boolean {
    const [x, y] = command.kind === 'paste' ? [command.x, command.y] : [command.toX, command.toY];
    const key = `${this.host.revision()}|${command.kind}|${x},${y}`;
    const cached = this.fitCache;
    if (cached?.key === key && cached.fragment === fragment) return cached.fits;
    const fits = this.host.check(command) === undefined;
    this.fitCache = { key, fragment, fits };
    return fits;
  }

  private hold(fragment: Fragment, selectPlaced: boolean, module?: number): void {
    this.paste = { fragment, selectPlaced, rotation: 0, ...(module !== undefined && { module }) };
    this.shownGhost.reset();
    this.drag = undefined;
    this.refresh();
  }

  /**
   * Where the paste in hand is held: at the cursor, or in the middle of the view without one
   * or with touch, where it waits there while the world is moved under it.
   */
  private pasteCell(): [number, number] {
    const point = this.host.touch() ? undefined : this.point;
    return cellOf(point ?? this.host.viewCenter());
  }

  /**
   * Places what is in hand. A paste is placed once and becomes the selection, ready to adjust;
   * a module stays in hand for the next copy. By touch a module is placed once too: its ghost
   * waits where the copy now lies, so it would only turn red and leave the player wondering;
   * another copy is a Copy and Paste of the selected one away.
   */
  private placePaste(): void {
    const { paste } = this;
    if (!paste) return;
    const { fragment } = paste;
    const [x, y] = pasteCorner(fragment, this.pasteCell());
    // An empty fragment places nothing, but is let go of all the same.
    if (!this.apply({ kind: 'paste', x, y, fragment })) return;
    if (!paste.selectPlaced && !this.host.touch()) return;
    this.paste = undefined;
    this.setSelection({ x, y, width: fragment.width, height: fragment.height });
  }

  private copy(): boolean {
    const area = this.selected;
    if (!area) return false;
    copyToClipboard(copyArea(this.host.world, area), this.host.world);
    this.refresh();
    return true;
  }

  /**
   * Copies the selection and deletes it; a refused delete leaves the clipboard as it was. By
   * touch, with no Ctrl+V, the emptied area stays selected, so Paste stays on the action bar.
   */
  private cut(): boolean {
    const area = this.selected;
    if (!area) return false;
    const fragment = copyArea(this.host.world, area);
    if (!this.delete()) return false;
    copyToClipboard(fragment, this.host.world);
    if (this.host.touch()) this.setSelection(area);
    this.refresh();
    return true;
  }

  /** Deletes the selection; true if it is gone (an empty one is just let go of). */
  private delete(): boolean {
    if (!this.selected || !this.apply({ kind: 'removeArea', area: this.selected })) return false;
    this.setSelection(undefined);
    return true;
  }

  private notifySize(key: string): void {
    const size = clipboardFor(this.host.world);
    if (size) this.host.notify(key, { width: size.width, height: size.height });
  }

  /**
   * Makes the selection a module, once it is named. Anything else in the way is said at once,
   * before the name is typed; the name itself is checked when it is given.
   */
  private makeModule(): void {
    const area = this.selected;
    if (!area) return;
    const name = this.host.world.label(area.x, area.y) ?? '?';
    const refusal = this.host.check({ kind: 'makeModule', area, name });
    if (refusal && refusal.reason !== 'name_taken') this.host.refuse(refusal);
    else this.host.nameModule(area);
  }

  private setSelection(rect: Rect | undefined): void {
    this.selected = rect;
    this.refresh();
  }

  /**
   * The selection grown to take in whole copies; growing past the largest area is said at
   * once, since every command on it would be refused.
   */
  private grown(area: Rect): Rect {
    const rect = this.wholeInstances(area);
    if (rect.width > MAX_AREA_SIZE || rect.height > MAX_AREA_SIZE) {
      this.host.refuse({ reason: 'outside' });
    }
    return rect;
  }

  /** The area grown until it cuts through no instance: an instance is selected whole or not at all. */
  private wholeInstances(area: Rect): Rect {
    let rect = area;
    for (let grown = true; grown;) {
      grown = false;
      for (const instance of this.host.world.instances) {
        const other = instanceRect(this.host.world, instance);
        if (!other || !rectsOverlap(rect, other)) continue;
        const union = unite(rect, other);
        if (union.width !== rect.width || union.height !== rect.height) {
          rect = union;
          grown = true;
        }
      }
    }
    return rect;
  }
}

function cellOf([wx, wy]: readonly [number, number]): [number, number] {
  return [Math.floor(wx), Math.floor(wy)];
}

/** The selection with the grabbed edges moved to the point, at least one cell and at most an area's size. */
function resized(from: Rect, edges: Edges, wx: number, wy: number, snap = true): Rect {
  const at = snap ? Math.round : (value: number): number => value;
  let left = from.x;
  let right = from.x + from.width;
  let top = from.y;
  let bottom = from.y + from.height;
  if (edges.left) left = Math.max(right - MAX_AREA_SIZE, Math.min(right - 1, at(wx)));
  if (edges.right) right = Math.min(left + MAX_AREA_SIZE, Math.max(left + 1, at(wx)));
  if (edges.top) top = Math.max(bottom - MAX_AREA_SIZE, Math.min(bottom - 1, at(wy)));
  if (edges.bottom) bottom = Math.min(top + MAX_AREA_SIZE, Math.max(top + 1, at(wy)));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function resizeCursor({ left, right, top, bottom }: Edges): string {
  if ((left && top) || (right && bottom)) return 'nwse-resize';
  if ((left && bottom) || (right && top)) return 'nesw-resize';
  return left || right ? 'ew-resize' : 'ns-resize';
}

/** The fragment is held by its middle. */
function pasteCorner(fragment: Fragment, [x, y]: readonly [number, number]): [number, number] {
  return [x - Math.floor((fragment.width - 1) / 2), y - Math.floor((fragment.height - 1) / 2)];
}

/** The rectangle from one cell to another, at most as large as an area may be. */
function spanning([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): Rect {
  const cx = Math.max(ax - MAX_AREA_SIZE + 1, Math.min(ax + MAX_AREA_SIZE - 1, bx));
  const cy = Math.max(ay - MAX_AREA_SIZE + 1, Math.min(ay + MAX_AREA_SIZE - 1, by));
  return {
    x: Math.min(ax, cx),
    y: Math.min(ay, cy),
    width: Math.abs(cx - ax) + 1,
    height: Math.abs(cy - ay) + 1,
  };
}

function unite(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}
