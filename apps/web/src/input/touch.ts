import { MIN_EDIT_CELL_SIZE, type Camera } from '../renderer/camera';
import type { Overlay } from '../renderer/renderer';

/** Holding a finger still this long breaks the block under it, or writes a label where there is none. */
export const LONG_PRESS_MS = 500;
/**
 * A hold shows only after this, and then fades in: a tap never flashes it, and nor does a drag
 * of the view, which gets going sooner than this.
 */
export const HOLD_SHOWN_AFTER_MS = 200;
/** A finger moving further than this (CSS px) drags the view instead of tapping or holding. */
const TAP_SLOP_PX = 10;
/** A second tap on the same cell within this long is a double tap. */
const DOUBLE_TAP_MS = 400;
/** A short buzz once a long press has done its job, where the device can (not iPhones). */
const LONG_PRESS_VIBRATION_MS = 25;

/** What fingers do to the world. */
export interface TouchActions {
  /** A tap on a cell while building: uses the block there or places the held one. */
  readonly tap: (x: number, y: number) => void;
  /** A double tap on a cell; false if it does nothing there (see PointerActions.openTemplateAt). */
  readonly openTemplateAt: (x: number, y: number) => boolean;
  /** A long press at the screen point (CSS px): breaks the block there; false if there is none. */
  readonly breakAt: (sx: number, sy: number) => boolean;
  /**
   * Writes a label at the screen point, or edits the one there: after a long press where there
   * is no block, or a tap with the label tool on. Called as the finger lifts, since only then
   * may a field take the focus and bring up the on-screen keyboard.
   */
  readonly writeLabelAt: (sx: number, sy: number) => void;
  /** Whether the label tool is on: the next tap writes a label instead of building. */
  readonly labelArmed: () => boolean;
  /** Whether fingers work on areas: an area is selected or something is in hand. */
  readonly selecting: () => boolean;
  /** Whether the next press starts a new selection (the select cursor). */
  readonly selectArmed: () => boolean;
  /**
   * Whether a press at the point of the world works on areas instead of moving the view: it
   * starts a selection, or grabs an edge or the whole of the selection.
   */
  readonly grabsArea: (wx: number, wy: number) => boolean;
  /** A tap on the world while working on areas; outside the selection it lets go of it. */
  readonly areaTap: (wx: number, wy: number) => void;
  readonly areaPress: (wx: number, wy: number, fresh: boolean) => void;
  readonly areaDrag: (wx: number, wy: number) => void;
  readonly areaRelease: () => void;
  /** The gesture was broken off (a second finger, the input detached) in the middle of an area drag. */
  readonly areaInterrupt: () => void;
}

type Gesture =
  /** One finger down and still: a tap if it lifts soon, a long press if it stays. */
  | {
      readonly kind: 'press';
      readonly id: number;
      readonly sx: number;
      readonly sy: number;
      readonly since: number;
      /** Set where a long press does something. */
      readonly timer: ReturnType<typeof setTimeout> | undefined;
    }
  /** One finger drags the view. */
  | { readonly kind: 'pan'; readonly id: number }
  /** Two fingers zoom and drag the view. */
  | { readonly kind: 'pinch' }
  /** One finger works on areas: draws, resizes or moves the selection. */
  | { readonly kind: 'area'; readonly id: number }
  /**
   * The press was held long enough: it broke a block, or else writes a label once the finger
   * lifts.
   */
  | {
      readonly kind: 'held';
      readonly sx: number;
      readonly sy: number;
      readonly label: boolean;
    };

interface Pair {
  readonly mid: readonly [number, number];
  readonly distance: number;
}

/**
 * Touch controls on the world canvas, for fingers and pens: a tap places or uses a block, a
 * long press breaks it (or writes a label where there is no block), one finger drags the view
 * and two fingers zoom it. With the label tool on, a tap writes a label. Working on areas, a finger draws a selection once the select cursor
 * is on, and moves or resizes the selection where it grabs it; elsewhere it still drags the view.
 */
export class TouchInput {
  /** Where each finger on the canvas is (CSS px). */
  private readonly fingers = new Map<number, readonly [number, number]>();
  private gesture: Gesture | undefined;
  /** The last tap, to tell a double tap. */
  private lastTap: { readonly x: number; readonly y: number; readonly at: number } | undefined;
  /** The cell last touched, shown by debug mode in place of the cell under the cursor. */
  touchedCell: readonly [number, number] | undefined;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly actions: TouchActions,
  ) {}

  attach(): void {
    const { canvas } = this;
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
  }

  detach(): void {
    const { canvas } = this;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.breakOff();
    this.gesture = undefined;
    this.fingers.clear();
  }

  /** The point of the world a finger working on areas aims at (in cells, with fractions). */
  aimedPoint(): [number, number] | undefined {
    const gesture = this.gesture;
    if (gesture?.kind !== 'area') return undefined;
    const finger = this.fingers.get(gesture.id);
    return finger && this.editablePoint(...finger);
  }

  /** How far a long press has come (0–1) and where, once it has lasted long enough to show. */
  hold(): Overlay['hold'] {
    const gesture = this.gesture;
    // A long press that writes a label keeps its ring full until the finger lifts.
    if (gesture?.kind === 'held' && gesture.label) {
      return {
        sx: gesture.sx,
        sy: gesture.sy,
        progress: 1,
        cell: this.camera.cellAt(gesture.sx, gesture.sy),
      };
    }
    if (gesture?.kind !== 'press' || gesture.timer === undefined) return undefined;
    const elapsed = performance.now() - gesture.since - HOLD_SHOWN_AFTER_MS;
    if (elapsed < 0) return undefined;
    const progress = Math.min(1, elapsed / (LONG_PRESS_MS - HOLD_SHOWN_AFTER_MS));
    return {
      sx: gesture.sx,
      sy: gesture.sy,
      progress,
      cell: this.camera.cellAt(gesture.sx, gesture.sy),
    };
  }

  /** The point of the world at the screen point, unless the view is zoomed out too far to edit. */
  private editablePoint(sx: number, sy: number): [number, number] | undefined {
    if (this.camera.cellSize < MIN_EDIT_CELL_SIZE) return undefined;
    return this.camera.screenToWorld(sx, sy);
  }

  /** Ends the gesture in progress without finishing it: no tap, no long press, no area drop. */
  private breakOff(): void {
    const gesture = this.gesture;
    if (gesture?.kind === 'press') clearTimeout(gesture.timer);
    else if (gesture?.kind === 'area') this.actions.areaInterrupt();
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse') return;
    // No emulated mouse events follow, so a field opened by this touch is not blurred by them.
    event.preventDefault();
    this.fingers.set(event.pointerId, [event.offsetX, event.offsetY]);
    this.canvas.setPointerCapture(event.pointerId);
    if (this.fingers.size === 1) this.startPress(event.pointerId, event.offsetX, event.offsetY);
    else if (this.fingers.size === 2) {
      this.breakOff();
      this.gesture = { kind: 'pinch' };
    }
  };

  private startPress(id: number, sx: number, sy: number): void {
    const point = this.editablePoint(sx, sy);
    this.touchedCell = point && [Math.floor(point[0]), Math.floor(point[1])];
    if (point && this.actions.grabsArea(...point)) {
      this.gesture = { kind: 'area', id };
      this.actions.areaPress(...point, this.actions.selectArmed());
      return;
    }
    // Working on areas or with the label tool, holding a finger does nothing; it may still drag.
    const holds = point !== undefined && !this.actions.selecting() && !this.actions.labelArmed();
    const timer = holds ? setTimeout(this.onLongPress, LONG_PRESS_MS) : undefined;
    this.gesture = { kind: 'press', id, sx, sy, since: performance.now(), timer };
  }

  private readonly onLongPress = (): void => {
    const gesture = this.gesture;
    if (gesture?.kind !== 'press') return;
    const { sx, sy } = gesture;
    this.gesture = { kind: 'held', sx, sy, label: !this.actions.breakAt(sx, sy) };
    if ('vibrate' in navigator) navigator.vibrate(LONG_PRESS_VIBRATION_MS);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const previous = this.fingers.get(event.pointerId);
    if (!previous) return;
    const before = this.pair();
    const [sx, sy] = [event.offsetX, event.offsetY];
    this.fingers.set(event.pointerId, [sx, sy]);
    const gesture = this.gesture;
    if (gesture?.kind === 'press' && gesture.id === event.pointerId) {
      if (Math.hypot(sx - gesture.sx, sy - gesture.sy) <= TAP_SLOP_PX) return;
      clearTimeout(gesture.timer);
      this.gesture = { kind: 'pan', id: gesture.id };
      // From where the finger came down, so the world stays under it.
      this.camera.panBy(gesture.sx - sx, gesture.sy - sy);
    } else if (gesture?.kind === 'pan' && gesture.id === event.pointerId) {
      this.camera.panBy(previous[0] - sx, previous[1] - sy);
    } else if (gesture?.kind === 'pinch') {
      this.pinch(before, this.pair());
    } else if (gesture?.kind === 'area' && gesture.id === event.pointerId) {
      const point = this.editablePoint(sx, sy);
      if (point) this.actions.areaDrag(...point);
    }
  };

  /** The first two fingers: the point between them and how far apart they are. */
  private pair(): Pair | undefined {
    const [a, b] = this.fingers.values();
    if (!a || !b) return undefined;
    return {
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      distance: Math.hypot(a[0] - b[0], a[1] - b[1]),
    };
  }

  /** Keeps the world under both fingers: drags it with their middle and zooms it with their spread. */
  private pinch(before: Pair | undefined, after: Pair | undefined): void {
    if (!before || !after || before.distance === 0) return;
    this.camera.panBy(before.mid[0] - after.mid[0], before.mid[1] - after.mid[1]);
    this.camera.zoomAt(after.mid[0], after.mid[1], after.distance / before.distance);
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.lift(event.pointerId, false);
  };

  /** The browser took the finger over (e.g. for a system gesture): nothing is done with it. */
  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.lift(event.pointerId, true);
  };

  private lift(id: number, cancelled: boolean): void {
    if (!this.fingers.delete(id)) return;
    const gesture = this.gesture;
    if (gesture?.kind === 'press' && gesture.id === id) {
      clearTimeout(gesture.timer);
      this.gesture = undefined;
      if (!cancelled) this.tap(gesture.sx, gesture.sy);
    } else if (gesture?.kind === 'held') {
      this.gesture = undefined;
      if (gesture.label && !cancelled) this.actions.writeLabelAt(gesture.sx, gesture.sy);
    } else if (gesture?.kind === 'area' && gesture.id === id) {
      this.gesture = undefined;
      if (cancelled) this.actions.areaInterrupt();
      else this.actions.areaRelease();
    } else if (gesture?.kind === 'pinch' && this.fingers.size === 1) {
      // The finger left behind goes on dragging the view; it is no tap.
      const [remaining] = this.fingers.keys();
      if (remaining !== undefined) this.gesture = { kind: 'pan', id: remaining };
    }
    if (this.fingers.size === 0) this.gesture = undefined;
  }

  private tap(sx: number, sy: number): void {
    const point = this.editablePoint(sx, sy);
    if (!point) return;
    if (this.actions.labelArmed()) {
      this.actions.writeLabelAt(sx, sy);
      return;
    }
    if (this.actions.selecting()) {
      this.actions.areaTap(...point);
      return;
    }
    const x = Math.floor(point[0]);
    const y = Math.floor(point[1]);
    if (!this.doubleTapped(x, y)) this.actions.tap(x, y);
  }

  /** Whether this tap makes a double tap that was taken care of. */
  private doubleTapped(x: number, y: number): boolean {
    const at = performance.now();
    const last = this.lastTap;
    this.lastTap = { x, y, at };
    if (!last || at - last.at > DOUBLE_TAP_MS || last.x !== x || last.y !== y) return false;
    // A third tap is a new tap, not another double tap.
    this.lastTap = undefined;
    return this.actions.openTemplateAt(x, y);
  }
}
