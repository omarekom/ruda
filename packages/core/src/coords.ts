/** Cells are integers in [WORLD_MIN, WORLD_MAX) on both axes. */
export const WORLD_MIN = -32000;
export const WORLD_MAX = 32000;

/** x grows east, y grows south. */
export enum Direction {
  North = 0,
  East = 1,
  South = 2,
  West = 3,
}

export const DIRECTIONS: readonly Direction[] = [
  Direction.North,
  Direction.East,
  Direction.South,
  Direction.West,
];

const DIRECTION_NAMES = ['north', 'east', 'south', 'west'] as const;

export function directionName(direction: Direction): string {
  return DIRECTION_NAMES[direction];
}

export function directionFromName(name: string): Direction | undefined {
  const index = DIRECTION_NAMES.indexOf(name as (typeof DIRECTION_NAMES)[number]);
  return index === -1 ? undefined : (index as Direction);
}

export enum Axis {
  Horizontal = 0,
  Vertical = 1,
}

const OFFSETS: Readonly<Record<Direction, readonly [number, number]>> = {
  [Direction.North]: [0, -1],
  [Direction.East]: [1, 0],
  [Direction.South]: [0, 1],
  [Direction.West]: [-1, 0],
};

export function offset(direction: Direction): readonly [number, number] {
  return OFFSETS[direction];
}

export function opposite(direction: Direction): Direction {
  return ((direction + 2) % 4) as Direction;
}

export function rotateClockwise(direction: Direction): Direction {
  return ((direction + 1) % 4) as Direction;
}

export function axisOf(direction: Direction): Axis {
  return direction === Direction.East || direction === Direction.West
    ? Axis.Horizontal
    : Axis.Vertical;
}

export function isInWorld(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= WORLD_MIN &&
    x < WORLD_MAX &&
    y >= WORLD_MIN &&
    y < WORLD_MAX
  );
}

// Coordinates are biased by 2^15 so a cell key is a non-negative integer below 2^32.
const CELL_BIAS = 32768;
const CELL_SPAN = 65536;

/** A unique number per cell; callers must pass in-world coordinates. */
export function cellKey(x: number, y: number): number {
  return (x + CELL_BIAS) * CELL_SPAN + (y + CELL_BIAS);
}

export function cellFromKey(key: number): [number, number] {
  return [Math.floor(key / CELL_SPAN) - CELL_BIAS, (key % CELL_SPAN) - CELL_BIAS];
}

/** Quarter turns clockwise. */
export type Rotation = 0 | 1 | 2 | 3;

export function addRotations(a: Rotation, b: Rotation): Rotation {
  return ((a + b) % 4) as Rotation;
}

export function inverseRotation(rotation: Rotation): Rotation {
  return ((4 - rotation) % 4) as Rotation;
}

export function rotateDirection(direction: Direction, rotation: Rotation): Direction {
  return ((direction + rotation) % 4) as Direction;
}

/** A rectangle of cells: its top left cell and its size in cells. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function rectContains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Whether `inner` lies wholly inside `outer`. */
export function rectInside(inner: Rect, outer: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Whether every cell of the rectangle lies in the world. */
export function rectInWorld(rect: Rect): boolean {
  return (
    rect.width >= 1 &&
    rect.height >= 1 &&
    isInWorld(rect.x, rect.y) &&
    isInWorld(rect.x + rect.width - 1, rect.y + rect.height - 1)
  );
}

/** The size of a width × height area after turning it. */
export function rotatedSize(width: number, height: number, rotation: Rotation): [number, number] {
  return rotation % 2 === 0 ? [width, height] : [height, width];
}

/**
 * Where cell (dx, dy) of a width × height area ends up, relative to the area's top left
 * corner, once the area is turned clockwise about itself.
 */
export function rotateCell(
  dx: number,
  dy: number,
  width: number,
  height: number,
  rotation: Rotation,
): [number, number] {
  switch (rotation) {
    case 0:
      return [dx, dy];
    case 1:
      return [height - 1 - dy, dx];
    case 2:
      return [width - 1 - dx, height - 1 - dy];
    case 3:
      return [dy, width - 1 - dx];
  }
}

/** The cell of the unturned width × height area that `rotateCell` moved to (rx, ry). */
export function unrotateCell(
  rx: number,
  ry: number,
  width: number,
  height: number,
  rotation: Rotation,
): [number, number] {
  const [turnedWidth, turnedHeight] = rotatedSize(width, height, rotation);
  return rotateCell(rx, ry, turnedWidth, turnedHeight, inverseRotation(rotation));
}
