/** How far (CSS px) a finger must move before the drawer follows it instead of being tapped. */
export const DRAG_SLOP_PX = 8;
/** How far (CSS px) a drag must go for the drawer to open or close when let go. */
export const DRAWER_SWIPE_PX = 30;

/** The edge of the screen a drawer closes towards. */
export type DrawerEdge = 'top' | 'right' | 'bottom' | 'left';

export interface DrawerDragOptions {
  /** Asked when a finger comes down, as a phone turned on its side moves the drawer. */
  readonly edge: () => DrawerEdge;
  /** How far the drawer slides from open to closed (CSS px). */
  readonly travel: () => number;
  readonly isOpen: () => boolean;
  /** While a finger drags the drawer: how far from open it is, from 0 to the travel. */
  readonly onDrag: (offset: number) => void;
  /** The finger let go of a dragged drawer: whether it is to end open. */
  readonly onRelease: (open: boolean) => void;
}

export interface DrawerDrag {
  /** For the drawer's pointerdown. */
  readonly down: (event: Pick<PointerEvent, 'clientX' | 'clientY' | 'pointerId'>) => void;
  /** For the drawer's click, in the capture phase: a drag over a button must not press it. */
  readonly click: (event: Pick<MouseEvent, 'stopPropagation' | 'preventDefault'>) => void;
  /** Stops following a finger, when the drawer goes away. */
  readonly stop: () => void;
}

interface Press {
  readonly pointerId: number;
  /** Where the finger came down, along the way the drawer slides (towards closing is positive). */
  readonly from: number;
  readonly startOffset: number;
  last: number;
  /** Which way the finger last moved: 1 towards closing, -1 towards opening. */
  direction: number;
  dragging: boolean;
}

/**
 * A drawer that follows a finger: it can be grabbed anywhere and slid back and forth, and when
 * let go it settles open or closed, the way the finger was moving. A press that does not move
 * stays a tap. Where the finger goes is watched on the whole window, as a drag often ends off
 * the drawer; capturing the pointer instead would take the clicks of the drawer's buttons.
 */
export function drawerDrag(options: DrawerDragOptions, target: EventTarget = window): DrawerDrag {
  let press: Press | undefined;
  /** The drawer was just dragged, so the click that ends the drag is not a press. */
  let dragged = false;

  let edge: DrawerEdge = 'bottom';

  /** Where a pointer is along the way the drawer slides, towards closing positive. */
  function along(event: Pick<PointerEvent, 'clientX' | 'clientY'>): number {
    switch (edge) {
      case 'top':
        return -event.clientY;
      case 'right':
        return event.clientX;
      case 'bottom':
        return event.clientY;
      case 'left':
        return -event.clientX;
    }
  }

  function offset(current: Press): number {
    const travel = options.travel();
    return Math.min(travel, Math.max(0, current.startOffset + current.last - current.from));
  }

  function move(event: Event): void {
    const pointer = event as PointerEvent;
    if (!press || pointer.pointerId !== press.pointerId) return;
    const position = along(pointer);
    if (Math.abs(position - press.last) >= 2) press.direction = Math.sign(position - press.last);
    press.last = position;
    if (!press.dragging && Math.abs(position - press.from) < DRAG_SLOP_PX) return;
    press.dragging = true;
    dragged = true;
    options.onDrag(offset(press));
  }

  function end(event: Event): void {
    const pointer = event as PointerEvent;
    if (!press || pointer.pointerId !== press.pointerId) return;
    const current = press;
    stop();
    if (!current.dragging) return;
    const open = options.isOpen();
    const moved = current.last - current.from;
    if (event.type === 'pointercancel' || Math.abs(moved) < DRAWER_SWIPE_PX) {
      options.onRelease(open);
    } else if (current.direction === Math.sign(moved)) {
      options.onRelease(moved < 0);
    } else {
      // Dragged one way and then back a little: it settles at the nearer end.
      options.onRelease(offset(current) < options.travel() / 2);
    }
  }

  function stop(): void {
    press = undefined;
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', end);
    target.removeEventListener('pointercancel', end);
  }

  return {
    down(event) {
      if (press) return;
      edge = options.edge();
      const from = along(event);
      press = {
        pointerId: event.pointerId,
        from,
        startOffset: options.isOpen() ? 0 : options.travel(),
        last: from,
        direction: 0,
        dragging: false,
      };
      dragged = false;
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', end);
      target.addEventListener('pointercancel', end);
    },
    click(event) {
      if (!dragged) return;
      dragged = false;
      event.stopPropagation();
      event.preventDefault();
    },
    stop,
  };
}
