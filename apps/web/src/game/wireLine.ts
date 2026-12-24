import type { Block, Command, PlacedBlock } from '@ruda/core';

type Cell = readonly [x: number, y: number];

/**
 * The cells a wire drawn from `start` toward `end` fills: a straight line along the axis the
 * drag went further on (horizontal on a tie), from the start up to the first cell that cannot
 * take the wire. A start with a wire already there is skipped, so a line can be drawn on from
 * it; one taken by any other block draws nothing.
 */
export function lineCells(
  [startX, startY]: Cell,
  [endX, endY]: Cell,
  canPlace: (x: number, y: number) => boolean,
  isWire: (x: number, y: number) => boolean,
): Cell[] {
  if (!canPlace(startX, startY) && !isWire(startX, startY)) return [];
  const dx = endX - startX;
  const dy = endY - startY;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const length = horizontal ? Math.abs(dx) : Math.abs(dy);
  const stepX = horizontal ? Math.sign(dx) : 0;
  const stepY = horizontal ? 0 : Math.sign(dy);
  const cells: Cell[] = [];
  for (let i = 0; i <= length; i++) {
    const x = startX + i * stepX;
    const y = startY + i * stepY;
    if (canPlace(x, y)) cells.push([x, y]);
    else if (i > 0) break;
  }
  return cells;
}

/**
 * The one command that lays the block in every cell of a line: a paste of the strip, so the
 * whole line is one edit to undo, or a plain place for a single cell.
 */
export function lineCommand(cells: readonly Cell[], block: Block): Command | undefined {
  const [first] = cells;
  if (!first) return undefined;
  if (cells.length === 1) return { kind: 'place', x: first[0], y: first[1], block };
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const blocks: PlacedBlock[] = cells.map(([cx, cy]) => [cx - x, cy - y, block]);
  return {
    kind: 'paste',
    x,
    y,
    fragment: {
      width: Math.max(...xs) - x + 1,
      height: Math.max(...ys) - y + 1,
      blocks,
      labels: [],
      instances: [],
    },
  };
}
