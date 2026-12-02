import { describe, expect, it } from 'vitest';
import {
  copyArea,
  createBlock,
  Direction,
  History,
  moduleFragment,
  moduleName,
  parseWorld,
  placementsOf,
  repairWorld,
  rotateFragment,
  RudaFileError,
  serializeWorld,
  Simulation,
  type Rect,
  type Rotation,
} from '../src';
import { findCycle } from '../src/modules';
import { simulationFrom } from './helpers';

const stone = createBlock('stone');

/** Makes the area a module, named by its corner label or else by its id, and returns its id. */
function makeModule(sim: Simulation, area: Rect): number {
  const id = sim.blocks.nextModuleId;
  const name = sim.blocks.label(area.x, area.y) ?? `M${id}`;
  expect(sim.execute({ kind: 'makeModule', area, name })).toBe(true);
  return id;
}

/** Places an instance of the module with its corner in (x, y). */
function placeInstance(
  sim: Simulation,
  module: number,
  x: number,
  y: number,
  rotation: Rotation = 0,
): void {
  const fragment = moduleFragment(sim.blocks, module);
  if (!fragment) throw new Error('No such module');
  const turned = rotateFragment(fragment, rotation);
  expect(sim.check({ kind: 'paste', x, y, fragment: turned })).toBeUndefined();
  sim.execute({ kind: 'paste', x, y, fragment: turned });
}

describe('modules', () => {
  it('copies the source into a new instance', () => {
    const sim = simulationFrom('L-o');
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Gate' });
    const module = makeModule(sim, { x: 0, y: 0, width: 3, height: 1 });
    placeInstance(sim, module, 0, 5);
    expect(sim.blocks.get(1, 5)).toEqual({ type: 'wire' });
    expect(sim.blocks.label(0, 5)).toBe('Gate');
    expect(moduleName(sim.blocks, module)).toBe('Gate');
  });

  it('changes every instance when the source changes', () => {
    const sim = simulationFrom('L-o');
    const module = makeModule(sim, { x: 0, y: 0, width: 3, height: 2 });
    placeInstance(sim, module, 0, 5);
    placeInstance(sim, module, 10, 5, 1);
    sim.execute({ kind: 'place', x: 1, y: 1, block: createBlock('torch', Direction.East) });
    expect(sim.blocks.get(1, 6)).toMatchObject({ type: 'torch', facing: Direction.East });
    // Turned clockwise, the 3 × 2 source becomes 2 × 3: (1, 1) lands in (0, 1).
    expect(sim.blocks.get(10, 6)).toMatchObject({ type: 'torch', facing: Direction.South });
    sim.execute({ kind: 'remove', x: 1, y: 0 });
    expect(sim.blocks.get(1, 5)).toBeUndefined();
    expect(sim.blocks.get(11, 6)).toBeUndefined();
  });

  it('keeps the name in the top left corner of a turned instance', () => {
    const sim = simulationFrom('SS');
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Name' });
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    placeInstance(sim, module, 5, 5, 1);
    expect(sim.blocks.label(5, 5)).toBe('Name');
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Renamed' });
    expect(sim.blocks.label(5, 5)).toBe('Renamed');
  });

  it('keeps one name when an instance is turned in place', () => {
    const sim = simulationFrom('SS\nSS');
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Name' });
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 2 });
    placeInstance(sim, module, 5, 5);
    const area = { x: 5, y: 5, width: 2, height: 2 };
    expect(sim.execute({ kind: 'moveArea', area, toX: 5, toY: 5, rotation: 1 })).toBe(true);
    expect(sim.blocks.label(5, 5)).toBe('Name');
    expect(sim.blocks.labelCount).toBe(2);
  });

  it('locks the blocks of an instance except its inputs', () => {
    const sim = simulationFrom('L)o');
    const module = makeModule(sim, { x: 0, y: 0, width: 3, height: 1 });
    placeInstance(sim, module, 0, 2);
    expect(sim.check({ kind: 'remove', x: 2, y: 2 })).toEqual({ reason: 'locked', module });
    expect(sim.execute({ kind: 'place', x: 2, y: 3, block: stone })).toBe(true);
    expect(sim.execute({ kind: 'interact', x: 1, y: 2 })).toBe(false);
    expect(sim.execute({ kind: 'label', x: 0, y: 2, text: 'x' })).toBe(false);
    // Its lever is its own: flipping it changes neither the source nor other copies.
    expect(sim.execute({ kind: 'interact', x: 0, y: 2 })).toBe(true);
    sim.step(2);
    expect(sim.isLampLit(2, 2)).toBe(true);
    expect(sim.isLampLit(2, 0)).toBe(false);
  });

  it('passes a change of delay on to the instances', () => {
    const sim = simulationFrom(')');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 3, 0);
    sim.execute({ kind: 'interact', x: 0, y: 0 });
    expect(sim.blocks.get(3, 0)).toMatchObject({ line: [false, false] });
  });

  it('connects wires outside to the border of an instance', () => {
    const sim = simulationFrom('-');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 1, 3);
    sim.execute({ kind: 'place', x: 0, y: 3, block: createBlock('power_block') });
    sim.execute({ kind: 'place', x: 2, y: 3, block: createBlock('lamp') });
    expect(sim.isLampLit(2, 3)).toBe(true);
  });

  it('keeps pistons from pushing across the border of an instance', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 2, 0);
    sim.execute({ kind: 'place', x: 0, y: 0 + 2, block: createBlock('power_block') });
    sim.execute({ kind: 'place', x: 1, y: 2, block: createBlock('piston', Direction.East) });
    sim.execute({ kind: 'place', x: 2, y: 2, block: stone });
    sim.step(3);
    expect(sim.blocks.get(1, 2)).toMatchObject({ extended: true });
    // A piston pushing into the instance stays retracted.
    sim.execute({ kind: 'place', x: 0, y: 1, block: createBlock('power_block') });
    sim.execute({ kind: 'place', x: 1, y: 0, block: createBlock('piston', Direction.East) });
    sim.step(3);
    expect(sim.blocks.get(1, 0)).toMatchObject({ extended: false });
    expect(sim.blocks.get(2, 0)).toEqual(stone);
  });

  /** A lever, a piston facing east and a stone; the copy's lever is on, so its piston pushed. */
  function pushedCopy() {
    const sim = simulationFrom('Lp');
    sim.execute({ kind: 'place', x: 2, y: 0, block: stone });
    const module = makeModule(sim, { x: 0, y: 0, width: 6, height: 1 });
    placeInstance(sim, module, 0, 3);
    sim.execute({ kind: 'interact', x: 0, y: 3 });
    sim.step(4);
    expect(sim.blocks.get(3, 3)).toEqual(stone);
    return sim;
  }

  const row = (sim: Simulation, y: number) =>
    [0, 1, 2, 3, 4, 5].map((x) => sim.blocks.get(x, y)?.type);

  it('rebuilds a copy whose piston moved blocks when its source changes', () => {
    const sim = pushedCopy();
    sim.execute({ kind: 'place', x: 3, y: 0, block: createBlock('lamp') });
    // The pushed stone is back where the source has it; the piston retracted to make room.
    expect(row(sim, 3)).toEqual(row(sim, 0));
    sim.execute({ kind: 'interact', x: 0, y: 3 });
    sim.step(4);
    expect(row(sim, 3)).toEqual(row(sim, 0));
  });

  it('rebuilds the copies when the last piston of a source is removed', () => {
    const sim = pushedCopy();
    sim.execute({ kind: 'remove', x: 1, y: 0 });
    expect(row(sim, 3)).toEqual(['lever', undefined, 'stone', undefined, undefined, undefined]);
  });

  it('builds a pasted instance from the source as it is now', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    placeInstance(sim, module, 0, 2);
    const fragment = copyArea(sim.blocks, { x: 0, y: 2, width: 2, height: 1 });
    sim.execute({ kind: 'place', x: 1, y: 0, block: stone });
    expect(sim.execute({ kind: 'paste', x: 0, y: 4, fragment })).toBe(true);
    expect(sim.blocks.get(1, 4)).toEqual(stone);
    expect(placementsOf(sim.blocks, module)).toHaveLength(2);
  });

  it('refuses to cut through an instance', () => {
    const sim = simulationFrom('SS');
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    placeInstance(sim, module, 0, 2);
    expect(sim.check({ kind: 'removeArea', area: { x: 1, y: 2, width: 2, height: 1 } })).toEqual({
      reason: 'overlap',
    });
    expect(sim.execute({ kind: 'removeArea', area: { x: 0, y: 2, width: 2, height: 1 } })).toBe(
      true,
    );
    expect(sim.blocks.instances[Symbol.iterator]().next().done).toBe(true);
  });

  it('places an instance only where its whole area is free', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    const fragment = moduleFragment(sim.blocks, module);
    if (!fragment) throw new Error('No module');
    // The source's second cell is empty, but the copy would have to empty it here.
    sim.execute({ kind: 'place', x: 6, y: 0, block: createBlock('lamp') });
    expect(sim.check({ kind: 'paste', x: 5, y: 0, fragment })).toEqual({ reason: 'occupied' });
    sim.execute({ kind: 'label', x: 6, y: 2, text: 'Note' });
    expect(sim.check({ kind: 'paste', x: 5, y: 2, fragment })).toEqual({ reason: 'occupied' });
    expect(sim.execute({ kind: 'paste', x: 5, y: 4, fragment })).toBe(true);
  });

  it('moves a used source only where its whole area is free', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    placeInstance(sim, module, 0, 3);
    sim.execute({ kind: 'place', x: 6, y: 0, block: createBlock('lamp') });
    const area = { x: 0, y: 0, width: 2, height: 1 };
    expect(sim.check({ kind: 'moveArea', area, toX: 5, toY: 0, rotation: 0 })).toEqual({
      reason: 'occupied',
    });
    // Onto part of itself is fine.
    expect(sim.execute({ kind: 'moveArea', area, toX: 1, toY: 0, rotation: 0 })).toBe(true);
    expect(sim.blocks.module(module)).toMatchObject({ x: 1, y: 0 });
  });

  it('cannot delete a module whose instances are placed', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 0, 2);
    placeInstance(sim, module, 0, 4);
    const source = { x: 0, y: 0, width: 1, height: 1 };
    expect(sim.check({ kind: 'removeArea', area: source })).toEqual({
      reason: 'in_use',
      module,
      count: 2,
    });
    sim.execute({ kind: 'removeArea', area: { x: 0, y: 2, width: 1, height: 3 } });
    expect(sim.execute({ kind: 'removeArea', area: source })).toBe(true);
    expect(sim.blocks.module(module)).toBeUndefined();
  });

  it('moves a whole source with its module', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 0, 3);
    const area = { x: 0, y: 0, width: 1, height: 1 };
    expect(sim.check({ kind: 'moveArea', area, toX: 5, toY: 0, rotation: 1 })).toEqual({
      reason: 'turns_source',
    });
    expect(sim.execute({ kind: 'moveArea', area, toX: 5, toY: 0, rotation: 0 })).toBe(true);
    expect(sim.blocks.module(module)).toMatchObject({ x: 5, y: 0 });
    sim.execute({ kind: 'remove', x: 5, y: 0 });
    expect(sim.blocks.get(0, 3)).toBeUndefined();
  });

  it('undoes making a module and placing an instance', () => {
    const sim = simulationFrom('S');
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 1, height: 1 }, name: 'M' });
    const fragment = moduleFragment(sim.blocks, 1);
    if (!fragment) throw new Error('No module');
    history.execute({ kind: 'paste', x: 2, y: 0, fragment });
    expect(sim.blocks.get(2, 0)).toEqual(stone);
    history.undo();
    expect(sim.blocks.get(2, 0)).toBeUndefined();
    history.undo();
    expect(sim.blocks.module(1)).toBeUndefined();
    history.redo();
    history.redo();
    expect(sim.blocks.instance(1)).toMatchObject({ module: 1, x: 2 });
    sim.execute({ kind: 'remove', x: 0, y: 0 });
    expect(sim.blocks.get(2, 0)).toBeUndefined();
  });

  it('undoes placing an instance whose piston has pushed since', () => {
    const sim = simulationFrom('Lp');
    sim.execute({ kind: 'place', x: 2, y: 0, block: stone });
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 6, height: 1 }, name: 'M' });
    const fragment = moduleFragment(sim.blocks, 1);
    if (!fragment) throw new Error('No module');
    history.execute({ kind: 'paste', x: 0, y: 3, fragment });
    history.execute({ kind: 'interact', x: 0, y: 3 });
    sim.step(4);
    expect(sim.blocks.get(3, 3)).toEqual(stone);
    history.undo();
    expect(history.undo()).toBe(true);
    expect([...sim.blocks.instances]).toEqual([]);
    expect(row(sim, 3)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(sim.blocks.module(1)).toBeDefined();
  });

  it('redoes removing an instance whose piston has pushed since', () => {
    const sim = pushedCopy();
    const history = new History(sim);
    history.execute({ kind: 'removeArea', area: { x: 0, y: 3, width: 6, height: 1 } });
    history.undo();
    // Rebuilt from the source, the copy is whole and its piston pushes again.
    expect(() => parseWorld(serializeWorld(sim.blocks, 'Copy'))).not.toThrow();
    sim.step(4);
    expect(row(sim, 3)).toEqual(['lever', 'piston', 'piston_head', 'stone', undefined, undefined]);
    // The lever goes off outside the history; the piston retracts and leaves the stone pushed.
    sim.execute({ kind: 'interact', x: 0, y: 3 });
    sim.step(4);
    expect(row(sim, 3)).toEqual(['lever', 'piston', undefined, 'stone', undefined, undefined]);
    expect(history.redo()).toBe(true);
    expect([...sim.blocks.instances]).toEqual([]);
  });
});

describe('nested modules', () => {
  /** A one-cell module B inside a 3 × 1 module A, and an instance of A. */
  function nestedWorld(rotation: Rotation = 0) {
    const sim = simulationFrom('S');
    const inner = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    const outer = makeModule(sim, { x: 0, y: 2, width: 3, height: 1 });
    placeInstance(sim, inner, 1, 2);
    placeInstance(sim, outer, 0, 5, rotation);
    return { sim, inner, outer };
  }

  it('changes copies nested in instances of other modules', () => {
    const { sim, inner } = nestedWorld();
    expect(sim.blocks.get(1, 5)).toEqual(stone);
    expect(placementsOf(sim.blocks, inner)).toHaveLength(2);
    sim.execute({ kind: 'remove', x: 0, y: 0 });
    expect(sim.blocks.get(1, 2)).toBeUndefined();
    expect(sim.blocks.get(1, 5)).toBeUndefined();
  });

  it('finds nested copies in turned instances', () => {
    const { sim } = nestedWorld(1);
    // Turned clockwise, the 3 × 1 source becomes 1 × 3 and its middle cell is (0, 1).
    expect(sim.blocks.get(0, 6)).toEqual(stone);
    sim.execute({ kind: 'remove', x: 0, y: 0 });
    expect(sim.blocks.get(0, 6)).toBeUndefined();
  });

  it('reaches the outer instances when an instance is placed in a source', () => {
    const { sim, inner } = nestedWorld();
    placeInstance(sim, inner, 2, 2);
    expect(sim.blocks.get(2, 5)).toEqual(stone);
  });

  it('takes the name of a nested copy away from turned outer copies with it', () => {
    // A 1 × 2 inner module, turned upside down inside a 3 × 3 outer one, whose copy is turned
    // a quarter: the nested copy's name sits in its own top left cell, which no cell of the
    // outer source turns to.
    const sim = simulationFrom('S\nS');
    const inner = makeModule(sim, { x: 0, y: 0, width: 1, height: 2 });
    const outer = makeModule(sim, { x: 4, y: 0, width: 3, height: 3 });
    placeInstance(sim, outer, 0, 5, 1);
    placeInstance(sim, inner, 5, 1, 2);
    const labels = (): string[] => {
      const found: string[] = [];
      sim.blocks.forEachLabel((x, y, text) => {
        if (y >= 5) found.push(`${x},${y} ${text}`);
      });
      return found.sort();
    };
    expect(labels()).toEqual(['0,5 M2', '0,6 M1']);
    const history = new History(sim);
    history.execute({ kind: 'removeArea', area: { x: 5, y: 1, width: 1, height: 2 } });
    expect(labels()).toEqual(['0,5 M2']);
    history.undo();
    expect(labels()).toEqual(['0,5 M2', '0,6 M1']);
    history.execute({
      kind: 'moveArea',
      area: { x: 5, y: 1, width: 1, height: 2 },
      toX: 6,
      toY: 1,
      rotation: 0,
    });
    expect(labels()).toEqual(['0,5 M2', '0,7 M1']);
  });
});

describe('module dependencies', () => {
  it('refuses an instance inside its own source', () => {
    const sim = new Simulation();
    const module = makeModule(sim, { x: 0, y: 0, width: 3, height: 3 });
    const fragment = moduleFragment(sim.blocks, module);
    if (!fragment) throw new Error('No module');
    // A copy as large as its source could only lie on it whole, over its name.
    expect(sim.check({ kind: 'paste', x: 0, y: 0, fragment })).toEqual({
      reason: 'covers_name',
      module,
    });
  });

  it('finds a cycle through another module', () => {
    // Copies the size of their source cannot form one today, since a copy never covers a
    // source's name cell; the check stays for copies smaller than their source.
    expect(
      findCycle([
        { module: 2, container: 1 },
        { module: 3, container: 2 },
        { module: 1, container: 3 },
      ]),
    ).toMatchObject({ module: 1 });
    expect(findCycle([{ module: 2, container: 1 }])).toBeUndefined();
  });

  it('refuses an instance on the name cell of a source', () => {
    const sim = new Simulation();
    const outer = makeModule(sim, { x: 0, y: 0, width: 5, height: 5 });
    const inner = makeModule(sim, { x: 10, y: 0, width: 2, height: 2 });
    const fragment = moduleFragment(sim.blocks, inner);
    if (!fragment) throw new Error('No module');
    expect(sim.check({ kind: 'paste', x: 0, y: 0, fragment })).toEqual({
      reason: 'covers_name',
      module: outer,
    });
    expect(sim.check({ kind: 'paste', x: 1, y: 0, fragment })).toBeUndefined();
    placeInstance(sim, inner, 12, 4);
    expect(
      sim.check({ kind: 'makeModule', area: { x: 12, y: 4, width: 3, height: 3 }, name: 'M' }),
    ).toEqual({
      reason: 'covers_name',
      module: 3,
    });
  });

  it('refuses instances on the name cell of a source on load', () => {
    const text = JSON.stringify({
      rudaversion: 3,
      name: 'x',
      blocks: {},
      labels: [
        [0, 0, 'A'],
        [10, 0, 'B'],
      ],
      modules: [
        [1, 0, 0, 5, 5],
        [2, 10, 0, 5, 5],
      ],
      instances: [
        [1, 2, 0, 0, 0],
        [2, 1, 10, 0, 0],
      ],
    });
    expect(() => parseWorld(text)).toThrow(RudaFileError);
    const repaired = repairWorld(text);
    expect(repaired.problems).toHaveLength(2);
    expect([...repaired.world.instances]).toHaveLength(0);
  });
});

describe('modules in files', () => {
  it('round-trips modules and instances', () => {
    const sim = simulationFrom('L-o');
    const module = makeModule(sim, { x: 0, y: 0, width: 3, height: 1 });
    placeInstance(sim, module, 0, 4, 2);
    const text = serializeWorld(sim.blocks, 'Modules');
    expect(text).toContain('"modules":[[1,0,0,3,1]]');
    expect(text).toContain('"instances":[[1,1,0,4,2]]');
    const loaded = new Simulation(parseWorld(text).world);
    loaded.execute({ kind: 'remove', x: 1, y: 0 });
    expect(loaded.blocks.get(1, 4)).toBeUndefined();
  });

  it('rejects overlapping modules', () => {
    const text = JSON.stringify({
      rudaversion: 3,
      name: 'x',
      blocks: {},
      labels: [
        [0, 0, 'A'],
        [4, 4, 'B'],
      ],
      modules: [
        [1, 0, 0, 5, 5],
        [2, 4, 4, 5, 5],
      ],
    });
    expect(() => parseWorld(text)).toThrow(RudaFileError);
    expect(repairWorld(text).problems).toHaveLength(1);
  });

  const file = (modules: unknown, instances?: unknown): string =>
    JSON.stringify({
      rudaversion: 3,
      name: 'x',
      blocks: { stone: [0, 0] },
      labels: [[0, 0, 'A']],
      modules,
      ...(instances !== undefined && { instances }),
    });

  it.each([
    ['a module list that is not a list', file({ 1: [0, 0, 1, 1] })],
    ['a module with too few numbers', file([[1, 0, 0, 1]])],
    ['a module with a cell that is not a whole number', file([[1, 0.5, 0, 1, 1]])],
    ['a module of no size', file([[1, 0, 0, 0, 1]])],
    ['a module larger than an area may be', file([[1, 0, 0, 257, 1]])],
    ['a module reaching out of the world', file([[1, 0, 0, 32001, 1]])],
    ['a description that is not text', file([[1, 0, 0, 1, 1, 5]])],
    ['a description with control characters', file([[1, 0, 0, 1, 1, 'a\tb']])],
    [
      'the same module id twice',
      file([
        [1, 0, 0, 1, 1],
        [1, 5, 5, 1, 1],
      ]),
    ],
    ['an instance of a missing module', file([[1, 0, 0, 1, 1]], [[1, 7, 3, 0, 0]])],
    ['an instance turned more than three times', file([[1, 0, 0, 1, 1]], [[1, 1, 3, 0, 4]])],
    ['an instance with a text', file([[1, 0, 0, 1, 1]], [[1, 1, 3, 0, 0, 'x']])],
    [
      'the same instance id twice',
      file(
        [[1, 0, 0, 1, 1]],
        [
          [1, 1, 3, 0, 0],
          [1, 1, 5, 0, 0],
        ],
      ),
    ],
    [
      'overlapping instances',
      file(
        [[1, 0, 0, 1, 1]],
        [
          [1, 1, 3, 0, 0],
          [2, 1, 3, 0, 0],
        ],
      ),
    ],
    ['an instance on the source', file([[1, 0, 0, 1, 1]], [[1, 1, 0, 0, 0]])],
  ])('rejects %s and leaves only that out when repairing', (_what, text) => {
    expect(() => parseWorld(text)).toThrow(RudaFileError);
    const repaired = repairWorld(text);
    expect(repaired.problems).toHaveLength(1);
    expect(repaired.world.get(0, 0)).toEqual(stone);
  });

  it('keeps giving out new ids after the highest ones in a file', () => {
    const text = file([[7, 0, 0, 1, 1]], [[4, 7, 3, 0, 0]]);
    const sim = new Simulation(parseWorld(text).world);
    expect(sim.blocks.nextModuleId).toBe(8);
    expect(sim.blocks.nextInstanceId).toBe(5);
  });
});

describe('module descriptions', () => {
  it('describes a module outside the history and keeps it in the file', () => {
    const sim = simulationFrom('S');
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 1, height: 1 }, name: 'M' });
    const text = 'Adds two bits.\nInputs on the left, sum on the right.';
    expect(history.execute({ kind: 'describeModule', module: 1, text })).toBe(true);
    expect(sim.blocks.description(1)).toBe(text);
    // The same text again changes nothing.
    expect(history.execute({ kind: 'describeModule', module: 1, text })).toBe(false);

    const loaded = parseWorld(serializeWorld(sim.blocks, 'Described')).world;
    expect(loaded.description(1)).toBe(text);

    // Undo takes back making the module, not the description, which comes back with it.
    history.undo();
    expect(sim.blocks.module(1)).toBeUndefined();
    expect(serializeWorld(sim.blocks, 'x')).not.toContain('Adds two bits');
    history.redo();
    expect(sim.blocks.description(1)).toBe(text);
  });

  it('describes a module that is in use', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 2, 0);
    expect(sim.execute({ kind: 'describeModule', module, text: 'Used' })).toBe(true);
    expect(sim.blocks.get(2, 0)).toEqual(stone);
  });

  it('refuses a description with control characters or one too long', () => {
    const sim = simulationFrom('S');
    sim.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 1, height: 1 }, name: 'M' });
    for (const text of ['tab\there', 'x'.repeat(2001)]) {
      expect(sim.check({ kind: 'describeModule', module: 1, text })).toEqual({
        reason: 'invalid_text',
      });
    }
  });

  it('keeps the description of a module whose source moves', () => {
    const sim = simulationFrom('S');
    sim.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 1, height: 1 }, name: 'M' });
    sim.execute({ kind: 'describeModule', module: 1, text: 'Note' });
    const area = { x: 0, y: 0, width: 1, height: 1 };
    sim.execute({ kind: 'moveArea', area, toX: 4, toY: 0, rotation: 0 });
    expect(sim.blocks.module(1)).toMatchObject({ x: 4 });
    expect(sim.blocks.description(1)).toBe('Note');
  });
});

describe('ending a module', () => {
  it('ends an unused module and keeps its blocks, undone in one step', () => {
    const sim = simulationFrom('S');
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 2, height: 1 }, name: 'M' });
    expect(history.execute({ kind: 'dissolveModule', module: 1 })).toBe(true);
    expect(sim.blocks.module(1)).toBeUndefined();
    expect(sim.blocks.get(0, 0)).toEqual(stone);
    history.undo();
    expect(sim.blocks.module(1)).toMatchObject({ x: 0, width: 2 });
  });

  it('refuses to end a module that is used', () => {
    const sim = simulationFrom('S');
    const module = makeModule(sim, { x: 0, y: 0, width: 1, height: 1 });
    placeInstance(sim, module, 3, 0);
    expect(sim.check({ kind: 'dissolveModule', module })).toEqual({
      reason: 'in_use',
      module,
      count: 1,
    });
  });
});

describe('the area an edit leaves', () => {
  it('names the areas of a move, both ways', () => {
    const sim = simulationFrom('SS');
    const history = new History(sim);
    const area = { x: 0, y: 0, width: 2, height: 1 };
    history.execute({ kind: 'moveArea', area, toX: 5, toY: 5, rotation: 1 });
    expect(sim.lastPatch?.to).toEqual({ x: 5, y: 5, width: 1, height: 2 });
    history.undo();
    expect(sim.lastPatch?.to).toEqual(area);
    history.execute({ kind: 'removeArea', area });
    history.undo();
    expect(sim.lastPatch?.to).toEqual(area);
    history.redo();
    expect(sim.lastPatch?.to).toBeUndefined();
  });
});

describe('undo of area edits the world has changed since', () => {
  it('stops at the area edit instead of undoing the one before it', () => {
    const sim = simulationFrom('Lp');
    sim.execute({ kind: 'place', x: 2, y: 0, block: stone });
    const history = new History(sim);
    history.execute({ kind: 'place', x: 0, y: 5, block: stone });
    history.execute({
      kind: 'moveArea',
      area: { x: 0, y: 0, width: 6, height: 1 },
      toX: 0,
      toY: 2,
      rotation: 0,
    });
    sim.execute({ kind: 'interact', x: 0, y: 2 });
    sim.step(4);
    expect(history.undo()).toBe(false);
    expect(history.stoppedAtChange).toBe(true);
    expect(sim.blocks.get(0, 5)).toEqual(stone);
    expect(history.undo()).toBe(true);
    expect(history.stoppedAtChange).toBe(false);
    expect(sim.blocks.get(0, 5)).toBeUndefined();
  });
});

describe('copies of a loaded file', () => {
  it('follow their source even when the file says otherwise', () => {
    const sim = simulationFrom('S-');
    const module = makeModule(sim, { x: 0, y: 0, width: 2, height: 1 });
    placeInstance(sim, module, 0, 3);
    const file = JSON.parse(serializeWorld(sim.blocks, 'Copies')) as {
      blocks: Record<string, number[]>;
    };
    // The copy's wire is gone and a lamp stands in for its stone.
    file.blocks = { stone: [0, 0], wire: [1, 0], lamp: [0, 3] };
    const loaded = parseWorld(JSON.stringify(file)).world;
    expect(loaded.get(0, 3)).toEqual(stone);
    expect(loaded.get(1, 3)).toEqual({ type: 'wire' });
  });
});

describe('pistons at the border of a source', () => {
  it('refuses to paste a piston whose head would reach into a source', () => {
    const sim = simulationFrom('#p');
    sim.step(3);
    expect(sim.blocks.get(1, 0)).toMatchObject({ extended: true });
    const fragment = copyArea(sim.blocks, { x: 1, y: 0, width: 2, height: 1 });
    makeModule(sim, { x: 6, y: 0, width: 3, height: 3 });
    expect(sim.check({ kind: 'paste', x: 5, y: 1, fragment })).toEqual({ reason: 'splits_piston' });
    expect(sim.check({ kind: 'paste', x: 6, y: 1, fragment })).toBeUndefined();
  });
});
