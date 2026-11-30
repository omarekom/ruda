import { attachesWire } from './blocks';
import { offset, opposite, type Direction } from './coords';
import type { ReadonlyWorld } from './world';

/**
 * Whether a wire at (x, y) attaches to its neighbour on the given side. Only reads cells, so a
 * preview can pass blocks that are not placed yet laid over the world.
 */
export function wireAttaches(
  world: Pick<ReadonlyWorld, 'get'>,
  x: number,
  y: number,
  side: Direction,
): boolean {
  const [dx, dy] = offset(side);
  const neighbour = world.get(x + dx, y + dy);
  return neighbour !== undefined && attachesWire(neighbour, opposite(side));
}
