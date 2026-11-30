import type { Block } from './blocks';
import { cellFromKey, cellKey, isInWorld, type Rect, type Rotation } from './coords';

export const CHUNK_SIZE = 32;
const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE;
// Chunk coordinates lie in [-1000, 1000); biasing by 1024 keeps keys non-negative.
const CHUNK_BIAS = 1024;
const CHUNK_SPAN = 2048;

interface Chunk {
  readonly cx: number;
  readonly cy: number;
  readonly cells: (Block | undefined)[];
  count: number;
}

/** A module's source: the area of the world that its copies follow. */
export interface ModuleArea extends Rect {
  readonly id: number;
}

/** A placed copy of a module, turned clockwise by `rotation` about its top left corner. */
export interface Instance {
  readonly id: number;
  readonly module: number;
  readonly x: number;
  readonly y: number;
  readonly rotation: Rotation;
}

export type BlockVisitor = (x: number, y: number, block: Block) => void;
export type LabelVisitor = (x: number, y: number, text: string) => void;

export interface ReadonlyWorld {
  get(x: number, y: number): Block | undefined;
  readonly blockCount: number;
  /** Visits every block in the inclusive rectangle. */
  forEachInRect(minX: number, minY: number, maxX: number, maxY: number, visit: BlockVisitor): void;
  forEach(visit: BlockVisitor): void;
  /** The text of the label that starts in the cell, if any. */
  label(x: number, y: number): string | undefined;
  readonly labelCount: number;
  forEachLabel(visit: LabelVisitor): void;
  module(id: number): ModuleArea | undefined;
  readonly modules: Iterable<ModuleArea>;
  instance(id: number): Instance | undefined;
  readonly instances: Iterable<Instance>;
  /** Notes on what the module does and how to use it, over several lines if needed. */
  description(module: number): string | undefined;
  /** Changes whenever a module or an instance is added or removed, for caching what follows from them. */
  readonly moduleVersion: number;
  /** Ids not used yet; ids only ever grow, so the same edits always give the same ids. */
  readonly nextModuleId: number;
  readonly nextInstanceId: number;
}

/**
 * A sparse grid of blocks; a chunk exists only while it holds at least one block. Labels are
 * a separate layer over the blocks: each starts in a cell and runs on to the east. Modules and
 * their instances are another layer: areas of the world, whose rules live in `modules.ts`.
 */
export class World implements ReadonlyWorld {
  private readonly chunks = new Map<number, Chunk>();
  private readonly labels = new Map<number, string>();
  private readonly moduleAreas = new Map<number, ModuleArea>();
  private readonly placed = new Map<number, Instance>();
  /**
   * Descriptions by module id. Kept when a module is removed: ids are never given out again,
   * and undoing the removal brings the module back with its description. Only those of modules
   * in the world are saved.
   */
  private readonly descriptions = new Map<number, string>();
  private count = 0;
  private version = 0;
  private moduleIds = 1;
  private instanceIds = 1;

  get blockCount(): number {
    return this.count;
  }

  get(x: number, y: number): Block | undefined {
    if (!isInWorld(x, y)) return undefined;
    return this.chunks.get(chunkKey(chunkCoord(x), chunkCoord(y)))?.cells[localIndex(x, y)];
  }

  /** Sets or clears a cell. Coordinates outside the world are an error. */
  set(x: number, y: number, block: Block | undefined): void {
    if (!isInWorld(x, y)) throw new RangeError(`Cell (${x}, ${y}) is outside the world`);
    const cx = chunkCoord(x);
    const cy = chunkCoord(y);
    const key = chunkKey(cx, cy);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      if (!block) return;
      chunk = { cx, cy, cells: new Array<Block | undefined>(CHUNK_AREA), count: 0 };
      this.chunks.set(key, chunk);
    }
    const index = localIndex(x, y);
    const delta = (block ? 1 : 0) - (chunk.cells[index] ? 1 : 0);
    chunk.cells[index] = block;
    chunk.count += delta;
    this.count += delta;
    if (chunk.count === 0) this.chunks.delete(key);
  }

  forEachInRect(minX: number, minY: number, maxX: number, maxY: number, visit: BlockVisitor): void {
    const minCx = chunkCoord(Math.floor(minX));
    const maxCx = chunkCoord(Math.floor(maxX));
    const minCy = chunkCoord(Math.floor(minY));
    const maxCy = chunkCoord(Math.floor(maxY));
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const chunk = this.chunks.get(chunkKey(cx, cy));
        if (chunk) visitChunk(chunk, minX, minY, maxX, maxY, visit);
      }
    }
  }

  forEach(visit: BlockVisitor): void {
    for (const chunk of this.chunks.values()) {
      visitChunk(chunk, -Infinity, -Infinity, Infinity, Infinity, visit);
    }
  }

  label(x: number, y: number): string | undefined {
    return isInWorld(x, y) ? this.labels.get(cellKey(x, y)) : undefined;
  }

  get labelCount(): number {
    return this.labels.size;
  }

  /** Sets or clears (with undefined) the label starting in a cell. Validity is the caller's job. */
  setLabel(x: number, y: number, text: string | undefined): void {
    if (!isInWorld(x, y)) throw new RangeError(`Cell (${x}, ${y}) is outside the world`);
    if (text === undefined) this.labels.delete(cellKey(x, y));
    else this.labels.set(cellKey(x, y), text);
  }

  forEachLabel(visit: LabelVisitor): void {
    for (const [key, text] of this.labels) visit(...cellFromKey(key), text);
  }

  module(id: number): ModuleArea | undefined {
    return this.moduleAreas.get(id);
  }

  get modules(): Iterable<ModuleArea> {
    return this.moduleAreas.values();
  }

  instance(id: number): Instance | undefined {
    return this.placed.get(id);
  }

  get instances(): Iterable<Instance> {
    return this.placed.values();
  }

  description(module: number): string | undefined {
    return this.descriptions.get(module);
  }

  /** Sets or clears (with undefined) a module's description. Validity is the caller's job. */
  setDescription(module: number, text: string | undefined): void {
    if (text === undefined) this.descriptions.delete(module);
    else this.descriptions.set(module, text);
  }

  get moduleVersion(): number {
    return this.version;
  }

  get nextModuleId(): number {
    return this.moduleIds;
  }

  get nextInstanceId(): number {
    return this.instanceIds;
  }

  /** Adds or replaces a module. Validity is the caller's job. */
  setModule(area: ModuleArea): void {
    this.moduleAreas.set(area.id, area);
    this.moduleIds = Math.max(this.moduleIds, area.id + 1);
    this.version++;
  }

  removeModule(id: number): void {
    if (this.moduleAreas.delete(id)) this.version++;
  }

  /** Adds or replaces an instance. Validity is the caller's job. */
  setInstance(instance: Instance): void {
    this.placed.set(instance.id, instance);
    this.instanceIds = Math.max(this.instanceIds, instance.id + 1);
    this.version++;
  }

  removeInstance(id: number): void {
    if (this.placed.delete(id)) this.version++;
  }
}

function visitChunk(
  chunk: Chunk,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  visit: BlockVisitor,
): void {
  const originX = chunk.cx * CHUNK_SIZE;
  const originY = chunk.cy * CHUNK_SIZE;
  chunk.cells.forEach((block, index) => {
    if (!block) return;
    const x = originX + (index % CHUNK_SIZE);
    const y = originY + Math.floor(index / CHUNK_SIZE);
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) visit(x, y, block);
  });
}

function chunkCoord(cell: number): number {
  return Math.floor(cell / CHUNK_SIZE);
}

function chunkKey(cx: number, cy: number): number {
  return (cx + CHUNK_BIAS) * CHUNK_SPAN + (cy + CHUNK_BIAS);
}

function localIndex(x: number, y: number): number {
  const lx = x - chunkCoord(x) * CHUNK_SIZE;
  const ly = y - chunkCoord(y) * CHUNK_SIZE;
  return ly * CHUNK_SIZE + lx;
}
