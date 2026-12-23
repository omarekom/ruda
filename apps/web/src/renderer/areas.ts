import { placementsOf, rectsOverlap, rotatedSize, type ReadonlyWorld, type Rect } from '@ruda/core';
import type { Camera } from './camera';
import { LABEL_FONT_FAMILY } from './labels';

const TINT_ALPHA = 0.12;
const BLINK_TINT_ALPHA = 0.45;
const SOURCE_FRAME_PX = 3;
const INSTANCE_FRAME_PX = 2;
/** The buttons' blue, so the selection belongs to the game's interface. */
const SELECTION_BLUE = '#7b85c6';
const SELECTION_TINT = 'rgba(123, 133, 198, 0.16)';
const SELECTION_HOT_TINT = 'rgba(123, 133, 198, 0.3)';
const HOVER_TINT = 'rgba(123, 133, 198, 0.16)';
const HOVER_LINE = 'rgba(123, 133, 198, 0.9)';
const ANTS_DASH_PX = 8;
const GHOST_BLOCKED = 'rgba(220, 40, 40, 0.35)';
const SIZE_FONT_PX = 22;
/** Radii of the round handles (CSS px); they stay the same size at every zoom. */
const CORNER_HANDLE_PX = 10;
const EDGE_HANDLE_PX = 8;
/** How much a handle under the cursor grows. */
const HANDLE_GROWTH_PX = 4;
/** An edge shorter than this (CSS px) has no handle in its middle, only the corners. */
const MIDDLE_HANDLE_ROOM_PX = 64;

/** A module's area on screen: its source, or one of the places its structure appears. */
export interface ModuleBox {
  readonly module: number;
  readonly rect: Rect;
  readonly source: boolean;
}

/** Each module gets its own colour, spread around the colour wheel by its id. */
export function moduleColor(module: number, alpha = 1): string {
  return `hsla(${(module * 137.508) % 360}, 65%, 55%, ${alpha})`;
}

/** Sources and every copy, nested ones included, that reach into the rectangle of cells. */
export function moduleBoxes(world: ReadonlyWorld, view: Rect): ModuleBox[] {
  const boxes: ModuleBox[] = [];
  for (const source of world.modules) {
    const add = (rect: Rect, isSource: boolean): void => {
      if (rectsOverlap(rect, view)) boxes.push({ module: source.id, rect, source: isSource });
    };
    add(source, true);
    for (const placement of placementsOf(world, source.id)) {
      const [width, height] = rotatedSize(placement.width, placement.height, placement.rotation);
      add({ x: placement.x, y: placement.y, width, height }, false);
    }
  }
  return boxes;
}

function screenRect(camera: Camera, rect: Rect): [number, number, number, number] {
  const [left, top] = camera.worldToScreen(rect.x, rect.y);
  return [left, top, rect.width * camera.cellSize, rect.height * camera.cellSize];
}

/** The soft tint of modules under the blocks, so a module reads as one whole. */
export function drawModuleTints(
  g: CanvasRenderingContext2D,
  world: ReadonlyWorld,
  camera: Camera,
  view: Rect,
  blinking: number | undefined,
): void {
  for (const { module, rect } of moduleBoxes(world, view)) {
    g.fillStyle = moduleColor(module, module === blinking ? BLINK_TINT_ALPHA : TINT_ALPHA);
    g.fillRect(...screenRect(camera, rect));
  }
}

/**
 * Frames over the blocks: a thick dashed one around a source, which is a template still being
 * built, and a thin solid one around each copy, which is fixed.
 */
export function drawModuleFrames(
  g: CanvasRenderingContext2D,
  world: ReadonlyWorld,
  camera: Camera,
  view: Rect,
  blinking: number | undefined,
): void {
  for (const { module, rect, source } of moduleBoxes(world, view)) {
    const width = source ? SOURCE_FRAME_PX : INSTANCE_FRAME_PX;
    const [left, top, w, h] = screenRect(camera, rect);
    g.lineWidth = width;
    g.strokeStyle = module === blinking ? '#fff' : moduleColor(module, source ? 0.95 : 0.75);
    g.setLineDash(source ? [width * 3, width * 2] : []);
    g.strokeRect(left + width / 2, top + width / 2, w - width, h - width);
  }
  g.setLineDash([]);
}

/** The edges of the selection that a handle moves: one at the middle of an edge, two at a corner. */
export interface Edges {
  readonly left: boolean;
  readonly right: boolean;
  readonly top: boolean;
  readonly bottom: boolean;
}

/**
 * The selection: a light blue tint, a white frame with blue marching ants, round handles on
 * its corners and edges, and its size. `shown` is where it is drawn while it glides toward
 * the cells it selects (`rect`); `active` is the handle under the cursor or being dragged.
 */
export function drawSelection(
  g: CanvasRenderingContext2D,
  camera: Camera,
  rect: Rect,
  shown: Rect,
  active: Edges | undefined,
  glow: number,
  hot: boolean,
  phase: number,
): void {
  const [left, top, w, h] = screenRect(camera, shown);
  g.fillStyle = hot ? SELECTION_HOT_TINT : SELECTION_TINT;
  g.fillRect(left, top, w, h);
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  g.strokeRect(left, top, w, h);
  g.lineWidth = 2;
  g.strokeStyle = '#fff';
  g.strokeRect(left, top, w, h);
  g.setLineDash([ANTS_DASH_PX, ANTS_DASH_PX]);
  g.lineDashOffset = -phase;
  g.strokeStyle = SELECTION_BLUE;
  g.strokeRect(left, top, w, h);
  g.setLineDash([]);
  g.lineDashOffset = 0;
  drawHandles(g, left, top, w, h, active, glow);
  drawSize(g, rect, left + CORNER_HANDLE_PX, top);
}

/** What a click would select: a faint blue outline under the cursor. */
export function drawHoverArea(g: CanvasRenderingContext2D, camera: Camera, rect: Rect): void {
  const [left, top, w, h] = screenRect(camera, rect);
  g.fillStyle = HOVER_TINT;
  g.fillRect(left, top, w, h);
  g.lineWidth = 2;
  g.strokeStyle = HOVER_LINE;
  g.strokeRect(left + 1, top + 1, w - 2, h - 2);
}

/** Round handles on the corners, and on the middle of each edge long enough to hold one. */
function drawHandles(
  g: CanvasRenderingContext2D,
  left: number,
  top: number,
  w: number,
  h: number,
  active: Edges | undefined,
  glow: number,
): void {
  const columns: [number, 'left' | 'middle' | 'right'][] = [
    [left, 'left'],
    [left + w, 'right'],
  ];
  const rows: [number, 'top' | 'middle' | 'bottom'][] = [
    [top, 'top'],
    [top + h, 'bottom'],
  ];
  if (w >= MIDDLE_HANDLE_ROOM_PX) columns.push([left + w / 2, 'middle']);
  if (h >= MIDDLE_HANDLE_ROOM_PX) rows.push([top + h / 2, 'middle']);
  for (const [x, column] of columns) {
    for (const [y, row] of rows) {
      if (column === 'middle' && row === 'middle') continue;
      const corner = column !== 'middle' && row !== 'middle';
      const lit =
        active !== undefined &&
        (column === 'middle' ? !active.left && !active.right : active[column]) &&
        (row === 'middle' ? !active.top && !active.bottom : active[row]);
      drawHandle(g, x, y, corner ? CORNER_HANDLE_PX : EDGE_HANDLE_PX, lit ? glow : 0);
    }
  }
}

/** A handle; `glow` (0–1) grows it and turns it blue, for the one under the cursor. */
function drawHandle(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  glow: number,
): void {
  const lit = glow > 0;
  const r = radius + HANDLE_GROWTH_PX * glow;
  g.beginPath();
  g.arc(x + 1, y + 2, r, 0, 2 * Math.PI);
  g.fillStyle = 'rgba(0, 0, 0, 0.3)';
  g.fill();
  g.beginPath();
  g.arc(x, y, r, 0, 2 * Math.PI);
  g.fillStyle = lit ? SELECTION_BLUE : '#fff';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = lit ? '#fff' : '#23242a';
  g.stroke();
}

function drawSize(g: CanvasRenderingContext2D, rect: Rect, left: number, top: number): void {
  const text = `${rect.width} × ${rect.height}`;
  g.font = `${SIZE_FONT_PX}px ${LABEL_FONT_FAMILY}`;
  g.textBaseline = 'middle';
  const width = g.measureText(text).width + 12;
  const height = SIZE_FONT_PX + 4;
  const y = Math.max(0, top - height - 8);
  g.fillStyle = 'rgba(20, 20, 24, 0.85)';
  g.fillRect(left, y, width, height);
  g.lineWidth = 1;
  g.strokeStyle = '#555';
  g.strokeRect(left + 0.5, y + 0.5, width - 1, height - 1);
  g.fillStyle = '#fff';
  g.fillText(text, left + 6, y + height / 2 + 1);
}

/** Over a ghost that does not fit: red. */
export function drawBlockedGhost(g: CanvasRenderingContext2D, camera: Camera, rect: Rect): void {
  g.fillStyle = GHOST_BLOCKED;
  g.fillRect(...screenRect(camera, rect));
}

/**
 * The frame of a ghost, so its whole area shows even where it has no blocks: red where it does
 * not fit, and green where it fits while it waits to be placed with a button.
 */
export function drawGhostFrame(
  g: CanvasRenderingContext2D,
  camera: Camera,
  rect: Rect,
  fits: boolean,
  waiting: boolean,
): void {
  const [left, top, w, h] = screenRect(camera, rect);
  g.lineWidth = waiting ? 3 : 2;
  g.strokeStyle = !fits
    ? 'rgba(255, 80, 80, 0.9)'
    : waiting
      ? 'rgba(90, 230, 110, 0.95)'
      : 'rgba(255, 255, 255, 0.8)';
  g.strokeRect(left + 1, top + 1, w - 2, h - 2);
}
