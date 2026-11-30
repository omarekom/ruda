import type { Rect } from '@ruda/core';

/** How fast the shown rectangle catches up with its target: the time to close about two thirds of the gap. */
const CATCH_UP_MS = 45;
/** Closer than this (in cells) on every side, it simply lands on the target. */
const LAND_CELLS = 0.01;

/**
 * A rectangle that glides toward where it should be instead of jumping there, so a selection
 * grows, shrinks and moves smoothly while it snaps to whole cells underneath. A rectangle that
 * appears starts where it is meant to be.
 */
export class SmoothRect {
  private shown: Rect | undefined;

  /** Moves the shown rectangle `dtMs` further toward `target` and returns it. */
  update(target: Rect | undefined, dtMs: number): Rect | undefined {
    const from = this.shown;
    if (!target || !from) {
      this.shown = target;
      return target;
    }
    const step = 1 - Math.exp(-dtMs / CATCH_UP_MS);
    const next = {
      x: approach(from.x, target.x, step),
      y: approach(from.y, target.y, step),
      width: approach(from.width, target.width, step),
      height: approach(from.height, target.height, step),
    };
    this.shown = next;
    return next;
  }

  /** Shows exactly `rect`, e.g. while it follows the cursor, and returns it. */
  jump(rect: Rect): Rect {
    this.shown = rect;
    return rect;
  }

  /** Forgets the shown rectangle, so the next one appears in place instead of gliding there. */
  reset(): void {
    this.shown = undefined;
  }
}

function approach(from: number, to: number, step: number): number {
  const next = from + (to - from) * step;
  return Math.abs(to - next) < LAND_CELLS ? to : next;
}
