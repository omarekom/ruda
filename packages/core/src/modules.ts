import type { Block } from './blocks';
import {
  addRotations,
  rectContains,
  rectInside,
  rotateCell,
  rotatedSize,
  rotateDirection,
  unrotateCell,
  type Rect,
  type Rotation,
} from './coords';
import type { Instance, ModuleArea, ReadonlyWorld, World } from './world';

/** The largest selection, module or pasted area, in cells along each side. */
export const MAX_AREA_SIZE = 256;

/**
 * Where a module's structure appears in the world: an instance, or a copy nested inside
 * another module's instance. Maps cell (dx, dy) of the source to the world.
 */
export interface Placement {
  readonly module: number;
  readonly x: number;
  readonly y: number;
  readonly rotation: Rotation;
  /** The size of the source, before turning. */
  readonly width: number;
  readonly height: number;
  /** The instances it goes through, outermost first; the last is the module's own instance. */
  readonly path: readonly number[];
  /** The top left cells of the copies it is nested in, which hold their names, not its labels. */
  readonly reserved: readonly (readonly [number, number])[];
}

export function instanceRect(world: ReadonlyWorld, instance: Instance): Rect | undefined {
  const source = world.module(instance.module);
  if (!source) return undefined;
  const [width, height] = rotatedSize(source.width, source.height, instance.rotation);
  return { x: instance.x, y: instance.y, width, height };
}

/** Where cell (dx, dy) of the module's source lies in the placement. */
export function placementCell(placement: Placement, dx: number, dy: number): [number, number] {
  const [rx, ry] = rotateCell(dx, dy, placement.width, placement.height, placement.rotation);
  return [placement.x + rx, placement.y + ry];
}

/**
 * Where a label starting in cell (dx, dy) of the source starts in the placement, if the
 * placement shows it. Labels read east whatever the turn, so the name (top left) stays top
 * left, and a label that would land there instead is left out. A copy nested in another one
 * leaves the outer copy's name cell to it, and labels of copies nested in the source are shown
 * by those copies' own placements, so every cell has one placement deciding its label.
 */
export function labelTarget(
  world: ReadonlyWorld,
  placement: Placement,
  dx: number,
  dy: number,
): [number, number] | undefined {
  const source = world.module(placement.module);
  if (!source) return undefined;
  const reserved = (x: number, y: number): boolean =>
    placement.reserved.some(([rx, ry]) => rx === x && ry === y);
  if (dx === 0 && dy === 0) {
    return reserved(placement.x, placement.y) ? undefined : [placement.x, placement.y];
  }
  if (instanceAt(world, source.x + dx, source.y + dy)) return undefined;
  const [rx, ry] = rotateCell(dx, dy, placement.width, placement.height, placement.rotation);
  const [x, y] = [placement.x + rx, placement.y + ry];
  return (rx === 0 && ry === 0) || reserved(x, y) ? undefined : [x, y];
}

export function rotateBlock(block: Block, rotation: Rotation): Block {
  if (rotation === 0 || !('facing' in block)) return block;
  return { ...block, facing: rotateDirection(block.facing, rotation) };
}

/**
 * Whether two blocks are the same part of a circuit: type, facing and delay. Everything else
 * (a lever's position, a lit torch, a delayer's signals, an extended piston) is state, which
 * each copy of a module keeps on its own.
 */
export function sameStructure(a: Block, b: Block): boolean {
  if (a.type !== b.type) return false;
  if ('facing' in a && 'facing' in b && a.facing !== b.facing) return false;
  if (a.type === 'delayer' && b.type === 'delayer') return a.line.length === b.line.length;
  return true;
}

/** The module's name: the label in the top left cell of its source. */
export function moduleName(world: ReadonlyWorld, id: number): string | undefined {
  const source = world.module(id);
  return source && world.label(source.x, source.y);
}

/**
 * Whether two names would name the same module. Names that differ only in case are too easily
 * mistaken for each other, so they count as the same.
 */
export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** A module other than `except` already called `name`, if there is one. */
export function moduleNamed(
  world: ReadonlyWorld,
  name: string,
  except?: number,
): number | undefined {
  for (const source of world.modules) {
    if (source.id === except) continue;
    const other = world.label(source.x, source.y);
    if (other !== undefined && sameName(other, name)) return source.id;
  }
  return undefined;
}

/** A grid of buckets, so finding the area at a cell does not go through every area. */
class AreaIndex<T> {
  private static readonly BUCKET = 32;
  private readonly buckets = new Map<number, { readonly rect: Rect; readonly item: T }[]>();

  add(rect: Rect, item: T): void {
    const { BUCKET } = AreaIndex;
    for (let bx = Math.floor(rect.x / BUCKET); bx * BUCKET < rect.x + rect.width; bx++) {
      for (let by = Math.floor(rect.y / BUCKET); by * BUCKET < rect.y + rect.height; by++) {
        const key = bucketKey(bx, by);
        const bucket = this.buckets.get(key) ?? [];
        bucket.push({ rect, item });
        this.buckets.set(key, bucket);
      }
    }
  }

  at(x: number, y: number): T | undefined {
    const { BUCKET } = AreaIndex;
    const bucket = this.buckets.get(bucketKey(Math.floor(x / BUCKET), Math.floor(y / BUCKET)));
    return bucket?.find(({ rect }) => rectContains(rect, x, y))?.item;
  }
}

function bucketKey(bx: number, by: number): number {
  return (bx + 2048) * 4096 + (by + 2048);
}

/** What follows from the world's modules and instances; rebuilt when they change. */
interface Layout {
  readonly version: number;
  readonly sources: AreaIndex<ModuleArea>;
  readonly instances: AreaIndex<Instance>;
  /** The module whose source holds each instance; missing for instances outside any source. */
  readonly containers: ReadonlyMap<number, number>;
  readonly placements: Map<number, readonly Placement[]>;
}

const layouts = new WeakMap<ReadonlyWorld, Layout>();

function layoutOf(world: ReadonlyWorld): Layout {
  const cached = layouts.get(world);
  if (cached?.version === world.moduleVersion) return cached;
  const sources = new AreaIndex<ModuleArea>();
  for (const source of world.modules) sources.add(source, source);
  const instances = new AreaIndex<Instance>();
  const containers = new Map<number, number>();
  for (const instance of world.instances) {
    const rect = instanceRect(world, instance);
    if (!rect) continue;
    instances.add(rect, instance);
    const container = sources.at(instance.x, instance.y);
    if (container && rectInside(rect, container)) containers.set(instance.id, container.id);
  }
  const layout = {
    version: world.moduleVersion,
    sources,
    instances,
    containers,
    placements: new Map(),
  };
  layouts.set(world, layout);
  return layout;
}

/** The instance whose area holds the cell; its blocks belong to the module and are locked. */
export function instanceAt(world: ReadonlyWorld, x: number, y: number): Instance | undefined {
  return world.moduleVersion === 0 ? undefined : layoutOf(world).instances.at(x, y);
}

/** The module whose source holds the cell. */
export function sourceAt(world: ReadonlyWorld, x: number, y: number): ModuleArea | undefined {
  return world.moduleVersion === 0 ? undefined : layoutOf(world).sources.at(x, y);
}

/** The module whose source holds the instance, if any. */
export function containerOf(world: ReadonlyWorld, instance: Instance): number | undefined {
  return layoutOf(world).containers.get(instance.id);
}

/** Every place the module's structure appears, nested copies included. */
export function placementsOf(world: ReadonlyWorld, module: number): readonly Placement[] {
  const layout = layoutOf(world);
  const cached = layout.placements.get(module);
  if (cached) return cached;
  const placements: Placement[] = [];
  const source = world.module(module);
  if (source) {
    for (const instance of world.instances) {
      if (instance.module !== module) continue;
      const own: Placement = {
        module,
        x: instance.x,
        y: instance.y,
        rotation: instance.rotation,
        width: source.width,
        height: source.height,
        path: [instance.id],
        reserved: [],
      };
      placements.push(own);
      const container = layout.containers.get(instance.id);
      const outer = container === undefined ? undefined : world.module(container);
      if (!outer || container === undefined) continue;
      for (const placement of placementsOf(world, container)) {
        placements.push(nested(placement, outer, own));
      }
    }
  }
  layout.placements.set(module, placements);
  return placements;
}

/** Every placement that goes through the instance: its own, those nested in it and its copies inside other copies. */
export function placementsThrough(world: ReadonlyWorld, instance: number): Placement[] {
  const found: Placement[] = [];
  for (const source of world.modules) {
    for (const placement of placementsOf(world, source.id)) {
      if (placement.path.includes(instance)) found.push(placement);
    }
  }
  return found.sort((a, b) => a.path.length - b.path.length);
}

/** Where `inner`, an instance inside `outer`'s source, appears in a placement of `outer`. */
function nested(placement: Placement, outer: ModuleArea, inner: Placement): Placement {
  const [width, height] = rotatedSize(inner.width, inner.height, inner.rotation);
  const [ax, ay] = rotateCell(
    inner.x - outer.x,
    inner.y - outer.y,
    outer.width,
    outer.height,
    placement.rotation,
  );
  const [bx, by] = rotateCell(
    inner.x - outer.x + width - 1,
    inner.y - outer.y + height - 1,
    outer.width,
    outer.height,
    placement.rotation,
  );
  return {
    ...inner,
    x: placement.x + Math.min(ax, bx),
    y: placement.y + Math.min(ay, by),
    rotation: addRotations(inner.rotation, placement.rotation),
    path: [...placement.path, ...inner.path],
    reserved: [...placement.reserved, [placement.x, placement.y]],
  };
}

/**
 * Names the innermost area holding the cell: an instance (down through the copies nested in
 * it), a source, or none. Pistons push only within one area, so their borders act as walls.
 */
export function areaKeyAt(world: ReadonlyWorld, x: number, y: number): string {
  if (world.moduleVersion === 0) return '';
  const instance = instanceAt(world, x, y);
  if (instance) return `i${instance.id}${nestedKey(world, instance, x, y)}`;
  const source = sourceAt(world, x, y);
  return source ? `m${source.id}` : '';
}

function nestedKey(world: ReadonlyWorld, instance: Instance, x: number, y: number): string {
  const source = world.module(instance.module);
  if (!source) return '';
  const [dx, dy] = unrotateCell(
    x - instance.x,
    y - instance.y,
    source.width,
    source.height,
    instance.rotation,
  );
  const inner = instanceAt(world, source.x + dx, source.y + dy);
  return inner ? `/i${inner.id}${nestedKey(world, inner, source.x + dx, source.y + dy)}` : '';
}

/**
 * The modules each module contains, directly or through others, given every instance and
 * the module whose source holds it.
 */
function containment(
  instances: Iterable<{ readonly module: number; readonly container: number | undefined }>,
): Map<number, Set<number>> {
  const direct = new Map<number, Set<number>>();
  for (const { module, container } of instances) {
    if (container === undefined) continue;
    const contained = direct.get(container) ?? new Set<number>();
    contained.add(module);
    direct.set(container, contained);
  }
  return direct;
}

/**
 * A module that contains itself, directly or through others, if there is one. Each instance
 * comes with the module whose source holds it.
 */
export function findCycle(
  instances: Iterable<{ readonly module: number; readonly container: number | undefined }>,
): { readonly module: number; readonly contained: number } | undefined {
  const direct = containment(instances);
  for (const [module, contained] of direct) {
    for (const first of contained) {
      const seen = new Set<number>();
      const queue = [first];
      for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
        if (next === module) return { module, contained: first };
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(...(direct.get(next) ?? []));
      }
    }
  }
  return undefined;
}

/** How many instances of the module are placed; a module in use cannot be deleted. */
export function instanceCount(world: ReadonlyWorld, module: number): number {
  let count = 0;
  for (const instance of world.instances) if (instance.module === module) count++;
  return count;
}

/** Writes cells and labels, keeping derived state (networks) in step. */
export interface CellWriter {
  setBlock(x: number, y: number, block: Block | undefined): void;
  setLabel(x: number, y: number, text: string | undefined): void;
}

/**
 * Makes one cell of a placement follow the source: the same structure, turned. A block that
 * already has that structure keeps its own state; a new one takes the source's.
 */
export function syncCell(
  world: ReadonlyWorld,
  placement: Placement,
  dx: number,
  dy: number,
  writer: CellWriter,
): void {
  const source = world.module(placement.module);
  if (!source) return;
  const from = world.get(source.x + dx, source.y + dy);
  const wanted = from && rotateBlock(from, placement.rotation);
  const [x, y] = placementCell(placement, dx, dy);
  const current = world.get(x, y);
  if (!wanted) {
    if (current) writer.setBlock(x, y, undefined);
  } else if (!current || !sameStructure(current, wanted)) {
    writer.setBlock(x, y, wanted);
  }
}

/** Makes the label starting in cell (dx, dy) of the source the same in a placement. */
export function syncLabel(
  world: ReadonlyWorld,
  placement: Placement,
  dx: number,
  dy: number,
  writer: CellWriter,
): void {
  const source = world.module(placement.module);
  const target = labelTarget(world, placement, dx, dy);
  if (!source || !target) return;
  const text = world.label(source.x + dx, source.y + dy);
  if (world.label(...target) !== text) writer.setLabel(...target, text);
}

/**
 * Makes a whole placement follow its source. Only cells that hold a block or a label in the
 * source or in the placement can differ, so only those are visited.
 */
export function syncPlacement(
  world: ReadonlyWorld,
  placement: Placement,
  writer: CellWriter,
): void {
  const source = world.module(placement.module);
  if (!source) return;
  const { width, height, rotation } = placement;
  const [turnedWidth, turnedHeight] = rotatedSize(width, height, rotation);
  const rect = { x: placement.x, y: placement.y, width: turnedWidth, height: turnedHeight };
  const cells = new Set<number>();
  const labels = new Set<number>();
  const key = (dx: number, dy: number): number => dy * width + dx;
  const fromPlacement = (x: number, y: number): [number, number] =>
    unrotateCell(x - rect.x, y - rect.y, width, height, rotation);
  forEachInArea(world, source, (x, y) => cells.add(key(x - source.x, y - source.y)));
  forEachInArea(world, rect, (x, y) => cells.add(key(...fromPlacement(x, y))));
  world.forEachLabel((x, y) => {
    if (rectContains(source, x, y)) labels.add(key(x - source.x, y - source.y));
    if (rectContains(rect, x, y)) labels.add(key(...fromPlacement(x, y)));
  });
  // The name always lands top left, whatever cell of the source the turn would take it to.
  labels.add(key(0, 0));
  for (const cell of cells)
    syncCell(world, placement, cell % width, Math.floor(cell / width), writer);
  for (const cell of labels) {
    syncLabel(world, placement, cell % width, Math.floor(cell / width), writer);
  }
  // The name moved to the top left corner, so where it would have turned to holds no label,
  // unless that is the name cell of a copy this one is nested in.
  const [x, y] = placementCell(placement, 0, 0);
  const keptName = x === placement.x && y === placement.y;
  const reserved = placement.reserved.some(([rx, ry]) => rx === x && ry === y);
  if (!keptName && !reserved && world.label(x, y) !== undefined) writer.setLabel(x, y, undefined);
}

function forEachInArea(
  world: ReadonlyWorld,
  area: Rect,
  visit: (x: number, y: number, block: Block) => void,
): void {
  world.forEachInRect(area.x, area.y, area.x + area.width - 1, area.y + area.height - 1, visit);
}

/**
 * Brings every copy in step with its source, as a file is loaded: a damaged or hand-made file
 * may hold copies that differ from their module. Modules inside other sources come first, so
 * the copies of those sources take in their up-to-date contents. Sources that hold a piston
 * are left as they are, since their copies' pistons may rightly have moved blocks.
 */
export function followSources(world: World): void {
  const writer: CellWriter = {
    setBlock: (x, y, block) => world.set(x, y, block),
    setLabel: (x, y, text) => world.setLabel(x, y, text),
  };
  const contained = new Map<number, number[]>();
  for (const instance of world.instances) {
    const container = containerOf(world, instance);
    if (container === undefined) continue;
    contained.set(container, [...(contained.get(container) ?? []), instance.module]);
  }
  const done = new Set<number>();
  const follow = (module: number): void => {
    if (done.has(module)) return;
    done.add(module);
    for (const inner of contained.get(module) ?? []) follow(inner);
    const source = world.module(module);
    if (!source || holdsPiston(world, source)) return;
    for (const placement of placementsOf(world, module)) syncPlacement(world, placement, writer);
  };
  for (const source of world.modules) follow(source.id);
}

/** Whether a piston (or its head) lies in the area. */
export function holdsPiston(world: ReadonlyWorld, area: Rect): boolean {
  let found = false;
  forEachInArea(world, area, (_x, _y, block) => {
    if (block.type === 'piston' || block.type === 'piston_head') found = true;
  });
  return found;
}
