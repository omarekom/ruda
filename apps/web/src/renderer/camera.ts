import { WORLD_MAX, WORLD_MIN, type Rect } from '@ruda/core';

export const MIN_CELL_SIZE = 4;
export const MAX_CELL_SIZE = 96;
export const DEFAULT_CELL_SIZE = 32;
/** Zoomed out below 25%, cells are too small to aim at, so the pointer cannot focus or edit them. */
export const MIN_EDIT_CELL_SIZE = DEFAULT_CELL_SIZE / 4;
/** A world with nothing built yet opens zoomed in to 300%, close enough to place the first blocks. */
export const NEW_WORLD_CELL_SIZE = DEFAULT_CELL_SIZE * 3;

/** Room in CSS pixels on each side of the view. */
export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface CellRect {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Maps between screen pixels (CSS px) and world cell coordinates. */
export class Camera {
  /** World point shown at the centre of the screen, in cells. */
  private centerX = 0.5;
  private centerY = 0.5;
  private size = DEFAULT_CELL_SIZE;
  private width = 0;
  private height = 0;

  /** Pixels per cell. */
  get cellSize(): number {
    return this.size;
  }

  /** World point shown at the centre of the screen, in cells. */
  get center(): readonly [number, number] {
    return [this.centerX, this.centerY];
  }

  /** Size of the view in CSS pixels. */
  get viewSize(): readonly [number, number] {
    return [this.width, this.height];
  }

  centerOn(x: number, y: number): void {
    this.centerX = clamp(x, WORLD_MIN, WORLD_MAX);
    this.centerY = clamp(y, WORLD_MIN, WORLD_MAX);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [
      this.centerX + (sx - this.width / 2) / this.size,
      this.centerY + (sy - this.height / 2) / this.size,
    ];
  }

  worldToScreen(wx: number, wy: number): [number, number] {
    return [
      (wx - this.centerX) * this.size + this.width / 2,
      (wy - this.centerY) * this.size + this.height / 2,
    ];
  }

  cellAt(sx: number, sy: number): [number, number] {
    const [wx, wy] = this.screenToWorld(sx, sy);
    return [Math.floor(wx), Math.floor(wy)];
  }

  setCellSize(size: number): void {
    this.size = clamp(size, MIN_CELL_SIZE, MAX_CELL_SIZE);
  }

  /**
   * Centres an area of cells in the part of the view left free by `inset` (CSS px kept clear on
   * each side, e.g. under the hotbar), zooming out as far as needed to show all of it there. It
   * zooms in only to fill the space, and then never past `zoomInUpTo` (a cell size), so by
   * default it never zooms in.
   */
  reveal(area: Rect, inset: Insets, zoomInUpTo = this.size): void {
    const freeWidth = this.width - inset.left - inset.right;
    const freeHeight = this.height - inset.top - inset.bottom;
    const fit = Math.min(freeWidth / area.width, freeHeight / area.height);
    if (fit > 0) this.setCellSize(Math.min(fit, Math.max(this.size, zoomInUpTo)));
    // The free part's middle lies off the view's middle by half the difference of the insets.
    const offsetX = (inset.left - inset.right) / 2 / this.size;
    const offsetY = (inset.top - inset.bottom) / 2 / this.size;
    this.centerOn(area.x + area.width / 2 - offsetX, area.y + area.height / 2 - offsetY);
  }

  /** Moves the view by a screen-space distance. */
  panBy(dx: number, dy: number): void {
    this.centerX = clamp(this.centerX + dx / this.size, WORLD_MIN, WORLD_MAX);
    this.centerY = clamp(this.centerY + dy / this.size, WORLD_MIN, WORLD_MAX);
  }

  /** Zooms by a factor while keeping the world point under (sx, sy) in place. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const [beforeX, beforeY] = this.screenToWorld(sx, sy);
    this.size = clamp(this.size * factor, MIN_CELL_SIZE, MAX_CELL_SIZE);
    const [afterX, afterY] = this.screenToWorld(sx, sy);
    this.panBy((beforeX - afterX) * this.size, (beforeY - afterY) * this.size);
  }

  /** Cells at least partly visible, clamped to the world. */
  visibleCells(): CellRect {
    const [left, top] = this.screenToWorld(0, 0);
    const [right, bottom] = this.screenToWorld(this.width, this.height);
    return {
      minX: Math.max(WORLD_MIN, Math.floor(left)),
      minY: Math.max(WORLD_MIN, Math.floor(top)),
      maxX: Math.min(WORLD_MAX - 1, Math.floor(right)),
      maxY: Math.min(WORLD_MAX - 1, Math.floor(bottom)),
    };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
