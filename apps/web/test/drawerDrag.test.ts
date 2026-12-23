import { describe, expect, it, vi } from 'vitest';
import {
  DRAG_SLOP_PX,
  DRAWER_SWIPE_PX,
  drawerDrag,
  type DrawerEdge,
} from '../src/input/drawerDrag';

const TRAVEL = 120;

function setup(edge: DrawerEdge = 'bottom', open = true) {
  const window = new EventTarget();
  const onDrag = vi.fn();
  const onRelease = vi.fn();
  const drag = drawerDrag(
    { edge: () => edge, travel: () => TRAVEL, isOpen: () => open, onDrag, onRelease },
    window,
  );
  /** A finger along the way the drawer slides: y for the top and bottom, x for the sides. */
  const at = (position: number) =>
    edge === 'top' || edge === 'bottom'
      ? { clientX: 0, clientY: position, pointerId: 1 }
      : { clientX: position, clientY: 0, pointerId: 1 };
  const fire = (type: string, position: number) =>
    window.dispatchEvent(Object.assign(new Event(type), at(position)));
  return {
    drag,
    onDrag,
    onRelease,
    down: (position: number) => drag.down(at(position)),
    move: (position: number) => fire('pointermove', position),
    up: (position: number) => fire('pointerup', position),
    cancel: (position: number) => fire('pointercancel', position),
  };
}

function click() {
  return { stopPropagation: vi.fn(), preventDefault: vi.fn() };
}

describe('drawerDrag', () => {
  it('follows the finger within its travel once it moves past the slop', () => {
    const { down, move, onDrag } = setup();
    down(500);
    move(500 + DRAG_SLOP_PX - 1);
    expect(onDrag).not.toHaveBeenCalled();
    move(540);
    move(800);
    move(300);
    expect(onDrag.mock.calls).toEqual([[40], [TRAVEL], [0]]);
  });

  it('closes when dragged towards its edge and opens when dragged away', () => {
    const closing = setup();
    closing.down(500);
    closing.move(560);
    closing.up(560);
    expect(closing.onRelease).toHaveBeenCalledWith(false);

    const opening = setup('bottom', false);
    opening.down(500);
    opening.move(440);
    opening.up(440);
    expect(opening.onRelease).toHaveBeenCalledWith(true);
  });

  it('slides along x for a drawer on the left edge', () => {
    const { down, move, up, onDrag, onRelease } = setup('left');
    down(200);
    move(150);
    up(150);
    expect(onDrag).toHaveBeenCalledWith(50);
    expect(onRelease).toHaveBeenCalledWith(false);
  });

  it('closes towards whichever edge it lies on', () => {
    const towards: [DrawerEdge, number][] = [
      ['top', -60],
      ['right', 60],
      ['bottom', 60],
      ['left', -60],
    ];
    for (const [edge, by] of towards) {
      const { down, move, up, onRelease } = setup(edge);
      down(300);
      move(300 + by);
      up(300 + by);
      expect(onRelease, edge).toHaveBeenCalledWith(false);
    }
  });

  it('settles back after a short drag or a cancelled one', () => {
    const short = setup();
    short.down(500);
    short.move(500 + DRAWER_SWIPE_PX - 1);
    short.up(500 + DRAWER_SWIPE_PX - 1);
    expect(short.onRelease).toHaveBeenCalledWith(true);

    const cancelled = setup();
    cancelled.down(500);
    cancelled.move(600);
    cancelled.cancel(600);
    expect(cancelled.onRelease).toHaveBeenCalledWith(true);
  });

  it('settles at the nearer end when the finger turned back', () => {
    const far = setup();
    far.down(500);
    far.move(600);
    far.move(590);
    far.up(590);
    expect(far.onRelease).toHaveBeenCalledWith(false);

    const near = setup();
    near.down(500);
    near.move(600);
    near.move(540);
    near.up(540);
    expect(near.onRelease).toHaveBeenCalledWith(true);
  });

  it('leaves a tap alone and swallows only the click that ends a drag', () => {
    const tap = setup();
    tap.down(500);
    tap.up(502);
    const tapClick = click();
    tap.drag.click(tapClick);
    expect(tap.onRelease).not.toHaveBeenCalled();
    expect(tapClick.preventDefault).not.toHaveBeenCalled();

    const dragged = setup();
    dragged.down(500);
    dragged.move(520);
    dragged.up(520);
    const ending = click();
    dragged.drag.click(ending);
    const next = click();
    dragged.drag.click(next);
    expect(ending.preventDefault).toHaveBeenCalled();
    expect(next.preventDefault).not.toHaveBeenCalled();
  });

  it('stops following the finger once it is lifted', () => {
    const { down, move, up, onDrag } = setup();
    down(500);
    move(520);
    up(520);
    move(560);
    expect(onDrag).toHaveBeenCalledTimes(1);
  });
});
