import { checkLayout, checkNames, EMPTY_CONTENT, type Patch, type Refusal } from '../areas';
import { blockFromState, isBlockType, stateOf, type Block } from '../blocks';
import { cellKey, isInWorld, type Rotation } from '../coords';
import { isValidDescription, isValidLabel } from '../labels';
import { followSources } from '../modules';
import { findBrokenPistons } from '../pistons';
import { World, type Instance, type ModuleArea, type ReadonlyWorld } from '../world';
import { RudaFileError } from './errors';
import { CURRENT_VERSION, migrate, type JsonObject } from './migrations';

/**
 * The `.ruda` file: blocks grouped by `type[:state…]`, each with flat `x, y` pairs, and the
 * labels as `[x, y, text]`, left out when there are none.
 */
export interface RudaFile {
  readonly rudaversion: number;
  readonly name: string;
  /** When the world was created, as an ISO 8601 time; missing in worlds made before it was kept. */
  readonly created?: string;
  readonly blocks: Readonly<Record<string, readonly number[]>>;
  readonly labels?: readonly RudaLabel[];
  readonly modules?: readonly RudaModule[];
  readonly instances?: readonly RudaInstance[];
}

export type RudaLabel = readonly [x: number, y: number, text: string];
/** A module's source area, with its description when it has one. */
export type RudaModule =
  | readonly [id: number, x: number, y: number, width: number, height: number]
  | readonly [id: number, x: number, y: number, width: number, height: number, description: string];
/** A placed copy of a module, turned clockwise by `rotation` quarter turns. */
export type RudaInstance = readonly [
  id: number,
  module: number,
  x: number,
  y: number,
  rotation: number,
];

export interface LoadedWorld {
  readonly name: string;
  readonly world: World;
  /** When the world was created (ISO 8601), if the file says. */
  readonly created: string | undefined;
}

/** A world read from a damaged file: what could be understood, and what went wrong. */
export interface RepairedWorld extends LoadedWorld {
  readonly problems: readonly string[];
}

/** Called for every defect found; the strict loader throws, the repairing one collects. */
type Report = (message: string) => void;

const STATE_SEPARATOR = ':';

/** Serializes a world as minified JSON. Output is canonical: keys and cells are sorted. */
export function serializeWorld(world: ReadonlyWorld, name: string, created?: string): string {
  const groups = new Map<string, [number, number][]>();
  world.forEach((x, y, block) => {
    const key = blockKey(block);
    const cells = groups.get(key) ?? [];
    cells.push([x, y]);
    groups.set(key, cells);
  });
  const blocks: Record<string, number[]> = {};
  for (const key of [...groups.keys()].sort()) {
    const cells = groups.get(key) ?? [];
    cells.sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
    blocks[key] = cells.flat();
  }
  const labels: RudaLabel[] = [];
  world.forEachLabel((x, y, text) => labels.push([x, y, text]));
  labels.sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const modules: RudaModule[] = [...world.modules]
    .sort((a, b) => a.id - b.id)
    .map(({ id, x, y, width, height }) => {
      const description = world.description(id);
      return description === undefined
        ? [id, x, y, width, height]
        : [id, x, y, width, height, description];
    });
  const instances: RudaInstance[] = [...world.instances]
    .sort((a, b) => a.id - b.id)
    .map(({ id, module, x, y, rotation }) => [id, module, x, y, rotation]);
  const file: RudaFile = {
    rudaversion: CURRENT_VERSION,
    name,
    ...(created !== undefined && { created }),
    blocks,
    ...(labels.length > 0 && { labels }),
    ...(modules.length > 0 && { modules }),
    ...(instances.length > 0 && { instances }),
  };
  return JSON.stringify(file);
}

/** Parses a `.ruda` file of any supported version. Throws `RudaFileError` on any defect. */
export function parseWorld(text: string): LoadedWorld {
  return buildWorld(parseJson(text), (message) => {
    throw invalid(message);
  });
}

/**
 * Loads as much of a damaged `.ruda` file as possible, skipping what cannot be understood and
 * listing every defect in `problems`. Still throws when the text is not valid JSON, is not a
 * Ruda world at all, or comes from a newer version.
 */
export function repairWorld(text: string): RepairedWorld {
  const problems: string[] = [];
  const loaded = buildWorld(parseJson(text), (message) => problems.push(message));
  return { ...loaded, problems };
}

/** What a `.ruda` text says about itself, read without loading the world. */
export interface FileHeader {
  /** The format version it was written in. */
  readonly version: number | undefined;
  /** When the world was created (ISO 8601). */
  readonly created: string | undefined;
}

/**
 * The version and creation time of a `.ruda` text, without loading it; each undefined if the
 * text does not say. Lets the app list worlds and tell older ones apart cheaply.
 */
export function fileHeader(text: string): FileHeader {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { version: undefined, created: undefined };
  }
  const version = isObject(json) ? json['rudaversion'] : undefined;
  const created = isObject(json) ? json['created'] : undefined;
  return {
    version: typeof version === 'number' && Number.isInteger(version) ? version : undefined,
    created: isTime(created) ? created : undefined,
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new RudaFileError('invalid_json', 'The file is not valid JSON');
  }
}

function buildWorld(json: unknown, report: Report): LoadedWorld {
  if (!isObject(json)) throw new RudaFileError('not_ruda', 'The file is not a JSON object');
  const file = migrate(json);
  const { name, blocks, created } = file;
  if (typeof name !== 'string') report('Missing world name');
  const createdOk = created === undefined || isTime(created);
  if (!createdOk) report('"created" must be an ISO 8601 time');
  if (!isObject(blocks)) report('Missing "blocks" object');

  const world = new World();
  const seen = new Set<number>();
  for (const [key, coordinates] of Object.entries(isObject(blocks) ? blocks : {})) {
    const block = blockFromKey(key);
    if (!block) {
      report(`Unknown block "${key}"`);
      continue;
    }
    if (!Array.isArray(coordinates)) {
      report(`Coordinates of "${key}" must be a flat list of x, y pairs`);
      continue;
    }
    if (coordinates.length % 2 !== 0) {
      report(`Coordinates of "${key}" must be a flat list of x, y pairs`);
    }
    for (let i = 0; i + 1 < coordinates.length; i += 2) {
      const x: unknown = coordinates[i];
      const y: unknown = coordinates[i + 1];
      if (typeof x !== 'number' || typeof y !== 'number' || !isInWorld(x, y)) {
        report(`Invalid cell (${String(x)}, ${String(y)}) for "${key}"`);
        continue;
      }
      const cell = cellKey(x, y);
      if (seen.has(cell)) {
        report(`Cell (${x}, ${y}) appears more than once`);
        continue;
      }
      seen.add(cell);
      world.set(x, y, block);
    }
  }
  for (const { x, y, problem } of findBrokenPistons(world)) {
    report(problem);
    world.set(x, y, undefined);
  }
  if (file.labels !== undefined) addLabels(world, file.labels, report);
  if (file.modules !== undefined) addModules(world, file.modules, report);
  if (file.instances !== undefined) addInstances(world, file.instances, report);
  followSources(world);
  return {
    name: typeof name === 'string' ? name : '',
    world,
    created: createdOk && typeof created === 'string' ? created : undefined,
  };
}

function addLabels(world: World, labels: unknown, report: Report): void {
  if (!Array.isArray(labels)) {
    report('"labels" must be a list of [x, y, text] entries');
    return;
  }
  for (const entry of labels as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 3) {
      report(`Invalid label ${JSON.stringify(entry)}`);
      continue;
    }
    const [x, y, text]: unknown[] = entry;
    if (typeof x !== 'number' || typeof y !== 'number' || !isInWorld(x, y)) {
      report(`Invalid cell (${String(x)}, ${String(y)}) for a label`);
    } else if (typeof text !== 'string' || !isValidLabel(text)) {
      report(`Invalid label text at (${x}, ${y})`);
    } else if (world.label(x, y) !== undefined) {
      report(`Two labels start in cell (${x}, ${y})`);
    } else {
      world.setLabel(x, y, text);
    }
  }
}

/** Adds each module that fits the rules of the world as it is so far; the rest are reported. */
function addModules(world: World, modules: unknown, report: Report): void {
  const message = '"modules" must be a list of [id, x, y, width, height, description?]';
  for (const [entry, description] of entries(modules, message, report, true)) {
    const [id, x, y, width, height] = entry;
    if (description !== undefined && !isValidDescription(description)) {
      report(`Module ${id} has an invalid description`);
      continue;
    }
    const source: ModuleArea = { id, x, y, width, height };
    const patch: Patch = { remove: EMPTY_CONTENT, add: { ...EMPTY_CONTENT, modules: [source] } };
    // Labels come first, so the module's name is already in its corner.
    const refusal = checkLayout(world, patch) ?? checkNames(world, patch);
    if (refusal) {
      report(`Module ${id} cannot be placed: ${refusalText(refusal)}`);
      continue;
    }
    world.setModule(source);
    if (description !== undefined) world.setDescription(id, description);
  }
}

function addInstances(world: World, instances: unknown, report: Report): void {
  const message = '"instances" must be a list of [id, module, x, y, rotation]';
  for (const [entry] of entries(instances, message, report, false)) {
    const [id, module, x, y, rotation] = entry;
    if (rotation < 0 || rotation > 3) {
      report(`Instance ${id} has an invalid rotation`);
      continue;
    }
    const instance: Instance = { id, module, x, y, rotation: rotation as Rotation };
    const refusal = checkLayout(world, {
      remove: EMPTY_CONTENT,
      add: { ...EMPTY_CONTENT, instances: [instance] },
    });
    if (refusal) report(`Instance ${id} cannot be placed: ${refusalText(refusal)}`);
    else world.setInstance(instance);
  }
}

type Quintuple = readonly [number, number, number, number, number];

/**
 * The entries of a list of five integers each, followed by a text where `withText` allows it;
 * bad ones are reported.
 */
function entries(
  list: unknown,
  message: string,
  report: Report,
  withText: boolean,
): [Quintuple, string | undefined][] {
  if (!Array.isArray(list)) {
    report(message);
    return [];
  }
  const valid: [Quintuple, string | undefined][] = [];
  for (const entry of list as unknown[]) {
    const numbers = Array.isArray(entry) ? (entry as unknown[]).slice(0, 5) : [];
    const text: unknown = Array.isArray(entry) ? (entry as unknown[])[5] : undefined;
    const length = Array.isArray(entry) ? entry.length : 0;
    const textOk = length === 5 || (withText && length === 6 && typeof text === 'string');
    if (numbers.length === 5 && numbers.every((value) => Number.isInteger(value)) && textOk) {
      valid.push([numbers as unknown as Quintuple, typeof text === 'string' ? text : undefined]);
    } else {
      report(`Invalid entry ${JSON.stringify(entry)}`);
    }
  }
  return valid;
}

function refusalText(refusal: Refusal): string {
  switch (refusal.reason) {
    case 'contains_itself':
      return `module ${refusal.module} would contain itself`;
    case 'changed':
      return 'its id is used twice or its module is missing';
    case 'name_required':
      return 'it has no name label in its top left cell';
    case 'name_taken':
      return `module ${refusal.module} has the same name`;
    default:
      return refusal.reason.replace('_', ' ');
  }
}

function blockKey(block: Block): string {
  return [block.type, ...stateOf(block)].join(STATE_SEPARATOR);
}

function blockFromKey(key: string): Block | undefined {
  const [type, ...state] = key.split(STATE_SEPARATOR);
  return type !== undefined && isBlockType(type) ? blockFromState(type, state) : undefined;
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): RudaFileError {
  return new RudaFileError('invalid_content', message);
}
