import type { Block } from './blocks';
import {
  addRotations,
  cellKey,
  isInWorld,
  offset,
  rectContains,
  rectInside,
  rectInWorld,
  rectsOverlap,
  rotateCell,
  rotatedSize,
  type Rect,
  type Rotation,
} from './coords';
import {
  findCycle,
  instanceAt,
  instanceRect,
  MAX_AREA_SIZE,
  rotateBlock,
  sameName,
} from './modules';
import { pistonPartner } from './pistons';
import { isValidLabel } from './labels';
import type { Instance, ModuleArea, ReadonlyWorld } from './world';

export type PlacedBlock = readonly [x: number, y: number, block: Block];
export type PlacedLabel = readonly [x: number, y: number, text: string];

/** An instance in a fragment, relative to the fragment's corner, with the size it covers. */
export interface FragmentInstance {
  readonly module: number;
  readonly x: number;
  readonly y: number;
  readonly rotation: Rotation;
  readonly width: number;
  readonly height: number;
}

/**
 * A copied area, as the clipboard holds it: blocks with their state, labels and instances,
 * relative to the area's top left corner. Instances name modules of the world it was copied
 * from; pasted elsewhere, they must be flattened to plain blocks first.
 */
export interface Fragment {
  readonly width: number;
  readonly height: number;
  readonly blocks: readonly PlacedBlock[];
  readonly labels: readonly PlacedLabel[];
  readonly instances: readonly FragmentInstance[];
}

/** Exact content of the world, in world coordinates and with ids. */
export interface AreaContent {
  readonly blocks: readonly PlacedBlock[];
  readonly labels: readonly PlacedLabel[];
  readonly instances: readonly Instance[];
  readonly modules: readonly ModuleArea[];
}

/**
 * Content to remove and content to add, as one edit. Removed content names what the world
 * holds (a block by its cell and type, the rest by cell or id) and is kept whole, so the
 * reverse edit can put it back.
 */
export interface Patch {
  readonly remove: AreaContent;
  readonly add: AreaContent;
  /** The area the edit took its content from and the area it left content in, for selecting them. */
  readonly from?: Rect;
  readonly to?: Rect;
}

/** Why an edit cannot be done. */
export type Refusal =
  /** Out of the world, or larger than an area may be. */
  | { readonly reason: 'outside' }
  /** A cell it would fill is taken. */
  | { readonly reason: 'occupied' }
  /** It would change part of an instance, which follows its module. */
  | { readonly reason: 'locked'; readonly module: number }
  /** It would cut through an instance or a source, or make module areas overlap. */
  | { readonly reason: 'overlap' }
  /** A module would end up inside itself. */
  | { readonly reason: 'contains_itself'; readonly module: number; readonly contained: number }
  /** A module whose instances are still placed would be deleted. */
  | { readonly reason: 'in_use'; readonly module: number; readonly count: number }
  /** An instance would hold the top left cell of a source, where the module's name goes. */
  | { readonly reason: 'covers_name'; readonly module: number }
  /** A whole source would be turned; its instances could not follow. */
  | { readonly reason: 'turns_source' }
  /** The border of a new module would run between a piston and its head. */
  | { readonly reason: 'splits_piston' }
  /** The world no longer holds what the edit removes (time went on since). */
  | { readonly reason: 'changed' }
  /** A description or a name that is too long or holds control characters. */
  | { readonly reason: 'invalid_text' }
  /** The module would be left without a name. */
  | { readonly reason: 'name_required'; readonly module: number }
  /** Another module, `module`, already has that name. */
  | { readonly reason: 'name_taken'; readonly module: number };

export const EMPTY_CONTENT: AreaContent = { blocks: [], labels: [], instances: [], modules: [] };

export function isAreaTooLarge(area: Rect): boolean {
  return area.width > MAX_AREA_SIZE || area.height > MAX_AREA_SIZE;
}

/**
 * Everything the area holds, for removing it: blocks (and the other half of a piston that
 * sticks out), labels starting in it, instances and sources wholly inside it. An instance
 * the area only partly covers cannot be split, so it is refused.
 */
export function contentOf(world: ReadonlyWorld, area: Rect): AreaContent | Refusal {
  if (!rectInWorld(area) || isAreaTooLarge(area)) return { reason: 'outside' };
  const instances: Instance[] = [];
  for (const instance of world.instances) {
    const rect = instanceRect(world, instance);
    if (!rect || !rectsOverlap(rect, area)) continue;
    if (!rectInside(rect, area)) return { reason: 'overlap' };
    instances.push(instance);
  }
  const blocks: PlacedBlock[] = [];
  const seen = new Set<number>();
  const add = (x: number, y: number, block: Block): void => {
    if (seen.has(cellKey(x, y))) return;
    seen.add(cellKey(x, y));
    blocks.push([x, y, block]);
  };
  forEachIn(world, area, (x, y, block) => {
    add(x, y, block);
    const partner = pistonPartner(world, x, y);
    const other = partner && world.get(...partner);
    if (partner && other) add(...partner, other);
  });
  const modules = [...world.modules].filter((source) => rectInside(source, area));
  return { blocks, labels: labelsIn(world, area), instances, modules };
}

/** A fragment of the area, for the clipboard. Instances the area only partly covers become plain blocks. */
export function copyArea(world: ReadonlyWorld, area: Rect): Fragment {
  const blocks: PlacedBlock[] = [];
  forEachIn(world, area, (x, y, block) => blocks.push([x, y, block]));
  const instances: FragmentInstance[] = [];
  for (const instance of world.instances) {
    const rect = instanceRect(world, instance);
    if (!rect || !rectInside(rect, area)) continue;
    instances.push({
      module: instance.module,
      rotation: instance.rotation,
      x: rect.x - area.x,
      y: rect.y - area.y,
      width: rect.width,
      height: rect.height,
    });
  }
  return {
    width: area.width,
    height: area.height,
    blocks: wholePistons(blocks, area).map(([x, y, block]) => [x - area.x, y - area.y, block]),
    labels: labelsIn(world, area).map(([x, y, text]) => [x - area.x, y - area.y, text]),
    instances,
  };
}

/** A fragment holding one instance of the module, to place it like a paste. */
export function moduleFragment(world: ReadonlyWorld, module: number): Fragment | undefined {
  const source = world.module(module);
  if (!source) return undefined;
  // Instances nested in the source are part of the module's structure, not of the fragment.
  const instance = {
    module,
    x: 0,
    y: 0,
    rotation: 0,
    width: source.width,
    height: source.height,
  } as const;
  return { ...copyArea(world, source), instances: [instance] };
}

/** The fragment with its instances turned into plain blocks, for pasting into another world. */
export function flattenFragment(fragment: Fragment): Fragment {
  return { ...fragment, instances: [] };
}

/** The fragment turned clockwise about itself. */
export function rotateFragment(fragment: Fragment, rotation: Rotation): Fragment {
  if (rotation === 0) return fragment;
  const { width, height } = fragment;
  const turn = (x: number, y: number): [number, number] =>
    rotateCell(x, y, width, height, rotation);
  const [turnedWidth, turnedHeight] = rotatedSize(width, height, rotation);
  return {
    width: turnedWidth,
    height: turnedHeight,
    blocks: fragment.blocks.map(([x, y, block]) => [...turn(x, y), rotateBlock(block, rotation)]),
    labels: fragment.labels.map(([x, y, text]) => [...turn(x, y), text]),
    instances: fragment.instances.map((instance) => {
      const [ax, ay] = turn(instance.x, instance.y);
      const [bx, by] = turn(instance.x + instance.width - 1, instance.y + instance.height - 1);
      const [w, h] = rotatedSize(instance.width, instance.height, rotation);
      return {
        ...instance,
        x: Math.min(ax, bx),
        y: Math.min(ay, by),
        rotation: addRotations(instance.rotation, rotation),
        width: w,
        height: h,
      };
    }),
  };
}

/**
 * The patch that places a fragment with its corner at (x, y). Instances of modules this world
 * does not have (or no longer has in that size) become plain blocks; the rest get new ids.
 */
export function pastePatch(world: ReadonlyWorld, x: number, y: number, fragment: Fragment): Patch {
  let nextId = world.nextInstanceId;
  const instances: Instance[] = [];
  for (const instance of fragment.instances) {
    const source = world.module(instance.module);
    const [width, height] = source
      ? rotatedSize(source.width, source.height, instance.rotation)
      : [0, 0];
    if (width !== instance.width || height !== instance.height) continue;
    const { module, rotation } = instance;
    instances.push({ id: nextId++, module, rotation, x: x + instance.x, y: y + instance.y });
  }
  return {
    remove: EMPTY_CONTENT,
    add: {
      blocks: fragment.blocks.map(([bx, by, block]) => [x + bx, y + by, block]),
      labels: fragment.labels.map(([lx, ly, text]) => [x + lx, y + ly, text]),
      instances,
      modules: [],
    },
    to: { x, y, width: fragment.width, height: fragment.height },
  };
}

/** The patch that moves everything in the area so its corner lands in (toX, toY), turned. */
export function movePatch(
  world: ReadonlyWorld,
  area: Rect,
  toX: number,
  toY: number,
  rotation: Rotation,
): Patch | Refusal {
  const content = contentOf(world, area);
  if ('reason' in content) return content;
  if (rotation !== 0 && content.modules.length > 0) return { reason: 'turns_source' };
  const turn = (x: number, y: number): [number, number] => {
    const [rx, ry] = rotateCell(x - area.x, y - area.y, area.width, area.height, rotation);
    return [toX + rx, toY + ry];
  };
  const moved = (rect: Rect): [number, number] => {
    const [ax, ay] = turn(rect.x, rect.y);
    const [bx, by] = turn(rect.x + rect.width - 1, rect.y + rect.height - 1);
    return [Math.min(ax, bx), Math.min(ay, by)];
  };
  const add: AreaContent = {
    blocks: wholePistons(content.blocks, area).map(([x, y, block]) => [
      ...turn(x, y),
      rotateBlock(block, rotation),
    ]),
    labels: content.labels.map(([x, y, text]) => [...turn(x, y), text]),
    instances: content.instances.map((instance) => {
      const rect = instanceRect(world, instance) ?? { ...instance, width: 1, height: 1 };
      const [x, y] = moved(rect);
      return { ...instance, x, y, rotation: addRotations(instance.rotation, rotation) };
    }),
    modules: content.modules.map((source) => ({
      ...source,
      x: toX + source.x - area.x,
      y: toY + source.y - area.y,
    })),
  };
  const [width, height] = rotatedSize(area.width, area.height, rotation);
  return { remove: content, add, from: area, to: { x: toX, y: toY, width, height } };
}

/** The patch that removes everything in the area. */
export function removePatch(world: ReadonlyWorld, area: Rect): Patch | Refusal {
  const content = contentOf(world, area);
  return 'reason' in content ? content : { remove: content, add: EMPTY_CONTENT, from: area };
}

/**
 * The patch that makes the area a new module's source, named by the label in its top left
 * cell, which takes the name if it does not hold it yet.
 */
export function makeModulePatch(world: ReadonlyWorld, area: Rect, name: string): Patch | Refusal {
  if (name === '') return { reason: 'name_required', module: world.nextModuleId };
  if (!isValidLabel(name)) return { reason: 'invalid_text' };
  const current = world.label(area.x, area.y);
  const renamed = current !== name;
  return {
    remove: {
      ...EMPTY_CONTENT,
      labels: renamed && current !== undefined ? [[area.x, area.y, current]] : [],
    },
    add: {
      ...EMPTY_CONTENT,
      labels: renamed ? [[area.x, area.y, name]] : [],
      modules: [{ id: world.nextModuleId, ...area }],
    },
    from: area,
    to: area,
  };
}

/** The patch that dissolves a module, leaving the blocks and labels of its source as they are. */
export function dissolveModulePatch(world: ReadonlyWorld, module: number): Patch | Refusal {
  const source = world.module(module);
  if (!source) return { reason: 'changed' };
  return {
    remove: { ...EMPTY_CONTENT, modules: [source] },
    add: EMPTY_CONTENT,
    from: source,
    to: source,
  };
}

/**
 * The patch with what it removes inside instances taken from the world as it is now. An
 * instance's cells belong to it alone, and its pistons move its blocks on their own, so
 * removing it removes whatever lies there now. Without this, a copy whose piston pushed a
 * block could never be undone or redone away.
 */
export function withCurrentInstances(world: ReadonlyWorld, patch: Patch): Patch {
  const rects = patch.remove.instances.flatMap(({ id }) => {
    const instance = world.instance(id);
    return (instance && instanceRect(world, instance)) ?? [];
  });
  if (rects.length === 0) return patch;
  const inside = (x: number, y: number): boolean => rects.some((rect) => rectContains(rect, x, y));
  const blocks = patch.remove.blocks.filter(([x, y]) => !inside(x, y));
  const labels = patch.remove.labels.filter(([x, y]) => !inside(x, y));
  for (const rect of rects) {
    forEachIn(world, rect, (x, y, block) => blocks.push([x, y, block]));
    labels.push(...labelsIn(world, rect));
  }
  return { ...patch, remove: { ...patch.remove, blocks, labels } };
}

/** The patch that undoes `patch` once it has been applied. */
export function reversePatch(patch: Patch): Patch {
  return {
    remove: patch.add,
    add: patch.remove,
    ...(patch.to && { from: patch.to }),
    ...(patch.from && { to: patch.from }),
  };
}

/**
 * Checks a patch against the world: everything it removes must be there, everything it adds
 * must fit, instances stay locked, module areas never cut through each other, no module ends
 * up inside itself, and copies and moved sources land on free cells.
 */
export function checkPatch(world: ReadonlyWorld, patch: Patch): Refusal | undefined {
  return checkLayout(world, patch) ?? checkFreeAreas(world, patch) ?? checkNames(world, patch);
}

/**
 * Every module has a name of its own: no patch may leave a module without the label in its
 * corner, or give it a name another module has. Only names the patch changes are checked (a
 * new module, a label put into or taken from a source's corner, an undone deletion); the others
 * were checked when they were given.
 */
export function checkNames(world: ReadonlyWorld, { remove, add }: Patch): Refusal | undefined {
  if (remove.labels.length + add.labels.length + add.modules.length === 0) return undefined;
  const addedLabels = new Map(add.labels.map(([x, y, text]) => [cellKey(x, y), text]));
  const removedLabels = new Set(remove.labels.map(([x, y]) => cellKey(x, y)));
  const labelAfter = (x: number, y: number): string | undefined => {
    const key = cellKey(x, y);
    return addedLabels.get(key) ?? (removedLabels.has(key) ? undefined : world.label(x, y));
  };
  const removedModules = new Set(remove.modules.map(({ id }) => id));
  const after = [
    ...[...world.modules].filter(({ id }) => !removedModules.has(id)),
    ...add.modules,
  ].map((source) => ({ id: source.id, name: labelAfter(source.x, source.y) }));
  for (const { id, name } of after) {
    const before = world.module(id);
    if (before && world.label(before.x, before.y) === name) continue;
    if (name === undefined) return { reason: 'name_required', module: id };
    const other = after.find(
      (module) => module.id !== id && module.name !== undefined && sameName(module.name, name),
    );
    if (other) return { reason: 'name_taken', module: other.id };
  }
  return undefined;
}

/**
 * `checkPatch` without requiring free cells under added instances and moved sources, for
 * loading a file, whose instances arrive after their blocks.
 */
export function checkLayout(world: ReadonlyWorld, patch: Patch): Refusal | undefined {
  const { remove, add } = patch;
  const removedCells = new Set<number>();
  for (const [x, y, block] of remove.blocks) {
    if (world.get(x, y)?.type !== block.type) return { reason: 'changed' };
    removedCells.add(cellKey(x, y));
    const partner = pistonPartner(world, x, y);
    if (partner) removedCells.add(cellKey(...partner));
  }
  const removedLabels = new Set<number>();
  for (const [x, y] of remove.labels) {
    if (world.label(x, y) === undefined) return { reason: 'changed' };
    removedLabels.add(cellKey(x, y));
  }
  const removedInstances = new Set(remove.instances.map(({ id }) => id));
  const removedModules = new Set(remove.modules.map(({ id }) => id));
  if (remove.instances.some(({ id }) => !world.instance(id))) return { reason: 'changed' };
  if (remove.modules.some(({ id }) => !world.module(id))) return { reason: 'changed' };

  // A module removed and not added back (moved) is deleted, which only an unused one can be.
  for (const id of removedModules) {
    if (add.modules.some((source) => source.id === id)) continue;
    let count = add.instances.filter((instance) => instance.module === id).length;
    for (const instance of world.instances) {
      if (instance.module === id && !removedInstances.has(instance.id)) count++;
    }
    if (count > 0) return { reason: 'in_use', module: id, count };
  }

  const modules = new Map<number, ModuleArea>();
  for (const source of world.modules)
    if (!removedModules.has(source.id)) modules.set(source.id, source);
  for (const source of add.modules) {
    if (modules.has(source.id)) return { reason: 'changed' };
    modules.set(source.id, source);
  }
  const instances = new Map<number, { readonly instance: Instance; readonly rect: Rect }>();
  const place = (instance: Instance): Refusal | undefined => {
    const source = modules.get(instance.module);
    if (!source) return { reason: 'changed' };
    if (instances.has(instance.id)) return { reason: 'changed' };
    const [width, height] = rotatedSize(source.width, source.height, instance.rotation);
    instances.set(instance.id, { instance, rect: { x: instance.x, y: instance.y, width, height } });
    return undefined;
  };
  for (const instance of world.instances) {
    if (removedInstances.has(instance.id)) continue;
    const refused = place(instance);
    if (refused) return refused;
  }
  for (const instance of add.instances) {
    const refused = place(instance);
    if (refused) return refused;
  }
  // Said before cells taken, since the name label is what takes the cell.
  const named = coveredName(add, modules, instances);
  if (named) return named;

  // Cells of instances that stay are locked; cells of added instances are filled by this patch.
  const lockedBy = (x: number, y: number): number | undefined => {
    const instance = instanceAt(world, x, y);
    return instance && !removedInstances.has(instance.id) ? instance.module : undefined;
  };
  for (const [x, y] of [...remove.blocks, ...remove.labels]) {
    const module = lockedBy(x, y);
    if (module !== undefined) return { reason: 'locked', module };
  }
  const filled = new Set<number>();
  for (const [x, y] of add.blocks) {
    if (!isInWorld(x, y)) return { reason: 'outside' };
    const key = cellKey(x, y);
    if (filled.has(key) || (world.get(x, y) && !removedCells.has(key)))
      return { reason: 'occupied' };
    filled.add(key);
    const module = lockedBy(x, y);
    if (module !== undefined) return { reason: 'locked', module };
  }
  const labelled = new Set<number>();
  for (const [x, y] of add.labels) {
    if (!isInWorld(x, y)) return { reason: 'outside' };
    const key = cellKey(x, y);
    if (labelled.has(key) || (world.label(x, y) !== undefined && !removedLabels.has(key))) {
      return { reason: 'occupied' };
    }
    labelled.add(key);
    const module = lockedBy(x, y);
    if (module !== undefined) return { reason: 'locked', module };
  }

  const refused =
    checkAreas(world, add, modules, instances, removedCells) ??
    checkAddedPistons(add, modules, instances);
  if (refused) return refused;
  if (
    remove.instances.length + add.instances.length + remove.modules.length + add.modules.length ===
    0
  ) {
    return undefined;
  }
  const cycle = findCycle(
    [...instances.values()].map(({ instance, rect }) => ({
      module: instance.module,
      container: [...modules.values()].find((source) => rectInside(rect, source))?.id,
    })),
  );
  return cycle && { reason: 'contains_itself', ...cycle };
}

/**
 * An added instance is built from its source and a moved source keeps its copies in step, so
 * neither may land on anything the patch does not remove: that would be overwritten without
 * undo, or join the source behind its copies' back.
 */
function checkFreeAreas(world: ReadonlyWorld, { remove, add }: Patch): Refusal | undefined {
  const removedModules = new Map(remove.modules.map((source) => [source.id, source]));
  const moved = (source: ModuleArea): boolean => {
    const before = removedModules.get(source.id);
    return before !== undefined && (before.x !== source.x || before.y !== source.y);
  };
  const rects: Rect[] = add.modules.filter(moved);
  const sizes = new Map<number, ModuleArea>();
  for (const source of world.modules) sizes.set(source.id, source);
  for (const source of add.modules) sizes.set(source.id, source);
  for (const instance of add.instances) {
    const source = sizes.get(instance.module);
    if (!source) continue;
    const [width, height] = rotatedSize(source.width, source.height, instance.rotation);
    rects.push({ x: instance.x, y: instance.y, width, height });
  }
  if (rects.length === 0) return undefined;

  const removedCells = new Set<number>();
  for (const [x, y] of remove.blocks) {
    removedCells.add(cellKey(x, y));
    const partner = pistonPartner(world, x, y);
    if (partner) removedCells.add(cellKey(...partner));
  }
  const removedLabels = new Set(remove.labels.map(([x, y]) => cellKey(x, y)));
  for (const rect of rects) {
    let taken = false;
    forEachIn(world, rect, (x, y) => {
      if (!removedCells.has(cellKey(x, y))) taken = true;
    });
    if (taken) return { reason: 'occupied' };
  }
  let labelTaken = false;
  world.forEachLabel((x, y) => {
    if (removedLabels.has(cellKey(x, y))) return;
    if (rects.some((rect) => rectContains(rect, x, y))) labelTaken = true;
  });
  return labelTaken ? { reason: 'occupied' } : undefined;
}

/** Added areas must lie in the world and never cut through other areas. */
function checkAreas(
  world: ReadonlyWorld,
  add: AreaContent,
  modules: ReadonlyMap<number, ModuleArea>,
  instances: ReadonlyMap<number, { readonly instance: Instance; readonly rect: Rect }>,
  removedCells: ReadonlySet<number>,
): Refusal | undefined {
  for (const source of add.modules) {
    if (!rectInWorld(source) || isAreaTooLarge(source)) return { reason: 'outside' };
    for (const other of modules.values()) {
      if (other.id !== source.id && rectsOverlap(other, source)) return { reason: 'overlap' };
    }
    for (const { rect } of instances.values()) {
      if (rectsOverlap(rect, source) && !rectInside(rect, source)) return { reason: 'overlap' };
    }
    let split = false;
    forEachIn(world, source, (x, y) => {
      const partner = pistonPartner(world, x, y);
      if (partner && !removedCells.has(cellKey(x, y)) && !rectContains(source, ...partner))
        split = true;
    });
    if (split) return { reason: 'splits_piston' };
  }
  for (const added of add.instances) {
    const rect = instances.get(added.id)?.rect;
    if (!rect || !rectInWorld(rect)) return { reason: 'outside' };
    for (const { instance, rect: other } of instances.values()) {
      if (instance.id !== added.id && rectsOverlap(rect, other)) return { reason: 'overlap' };
    }
    for (const source of modules.values()) {
      if (rectsOverlap(rect, source) && !rectInside(rect, source)) return { reason: 'overlap' };
    }
  }
  return undefined;
}

/**
 * An added piston and its head must lie in the same area, since pistons never reach across the
 * border of a source or an instance (a piston pasted just outside a source, its head inside).
 */
function checkAddedPistons(
  add: AreaContent,
  modules: ReadonlyMap<number, ModuleArea>,
  instances: ReadonlyMap<number, { readonly instance: Instance; readonly rect: Rect }>,
): Refusal | undefined {
  const areaOf = (x: number, y: number): string => {
    for (const { instance, rect } of instances.values()) {
      if (rectContains(rect, x, y)) return `i${instance.id}`;
    }
    for (const source of modules.values()) if (rectContains(source, x, y)) return `m${source.id}`;
    return '';
  };
  for (const [x, y, block] of add.blocks) {
    if (block.type !== 'piston' || !block.extended) continue;
    const [dx, dy] = offset(block.facing);
    if (areaOf(x, y) !== areaOf(x + dx, y + dy)) return { reason: 'splits_piston' };
  }
  return undefined;
}

/**
 * The name of a module is the label in its source's top left cell, which must stay free to
 * edit: an instance there would put its own module's name in its place.
 */
function coveredName(
  add: AreaContent,
  modules: ReadonlyMap<number, ModuleArea>,
  instances: ReadonlyMap<number, { readonly instance: Instance; readonly rect: Rect }>,
): Refusal | undefined {
  for (const source of add.modules) {
    for (const { rect } of instances.values()) {
      if (rectContains(rect, source.x, source.y))
        return { reason: 'covers_name', module: source.id };
    }
  }
  for (const added of add.instances) {
    const rect = instances.get(added.id)?.rect;
    for (const source of modules.values()) {
      if (rect && rectContains(rect, source.x, source.y)) {
        return { reason: 'covers_name', module: source.id };
      }
    }
  }
  return undefined;
}

function forEachIn(
  world: ReadonlyWorld,
  area: Rect,
  visit: (x: number, y: number, block: Block) => void,
): void {
  world.forEachInRect(area.x, area.y, area.x + area.width - 1, area.y + area.height - 1, visit);
}

function labelsIn(world: ReadonlyWorld, area: Rect): PlacedLabel[] {
  const labels: PlacedLabel[] = [];
  world.forEachLabel((x, y, text) => {
    if (rectContains(area, x, y)) labels.push([x, y, text]);
  });
  return labels;
}

/**
 * The blocks inside the area, with pistons made whole: one whose head sticks out is taken
 * retracted, and a head whose piston is outside is left out.
 */
function wholePistons(blocks: readonly PlacedBlock[], area: Rect): PlacedBlock[] {
  const inside = blocks.filter(([x, y]) => rectContains(area, x, y));
  const cells = new Map(inside.map(([x, y, block]) => [cellKey(x, y), block]));
  const result: PlacedBlock[] = [];
  for (const [x, y, block] of inside) {
    if (block.type === 'piston' && block.extended) {
      const [dx, dy] = offset(block.facing);
      const head = cells.get(cellKey(x + dx, y + dy));
      result.push([x, y, head?.type === 'piston_head' ? block : { ...block, extended: false }]);
    } else if (block.type === 'piston_head') {
      const [dx, dy] = offset(block.facing);
      const piston = cells.get(cellKey(x - dx, y - dy));
      if (piston?.type === 'piston' && piston.extended) result.push([x, y, block]);
    } else {
      result.push([x, y, block]);
    }
  }
  return result;
}
