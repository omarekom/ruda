import type { Rect } from './coords';
import { instanceRect } from './modules';
import type { ReadonlyWorld } from './world';

/**
 * The smallest rectangle holding everything in the world: its blocks, the cells its labels
 * start in, and the areas of its modules and their copies (which may have empty cells).
 * Undefined for a world with nothing in it.
 */
export function contentBounds(world: ReadonlyWorld): Rect | undefined {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const include = (x: number, y: number, width = 1, height = 1): void => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width - 1);
    maxY = Math.max(maxY, y + height - 1);
  };
  world.forEach((x, y) => include(x, y));
  world.forEachLabel((x, y) => include(x, y));
  for (const area of world.modules) include(area.x, area.y, area.width, area.height);
  for (const instance of world.instances) {
    const rect = instanceRect(world, instance);
    if (rect) include(rect.x, rect.y, rect.width, rect.height);
  }
  if (minX > maxX) return undefined;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
