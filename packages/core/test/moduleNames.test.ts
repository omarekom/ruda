import { describe, expect, it } from 'vitest';
import { History, moduleName, parseWorld, repairWorld, Simulation, type Rect } from '../src';

function makeModule(sim: Simulation, area: Rect, name: string): number {
  const id = sim.blocks.nextModuleId;
  expect(sim.execute({ kind: 'makeModule', area, name })).toBe(true);
  return id;
}

const at = (x: number): Rect => ({ x, y: 0, width: 3, height: 2 });

describe('module names', () => {
  it('makes a module with its name in the top left cell, undone in one step', () => {
    const sim = new Simulation();
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: at(0), name: 'Adder' });
    expect(moduleName(sim.blocks, 1)).toBe('Adder');
    expect(history.undo()).toBe(true);
    expect(sim.blocks.module(1)).toBeUndefined();
    expect(sim.blocks.label(0, 0)).toBeUndefined();
  });

  it('replaces the label in the corner with the name, and gives it back on undo', () => {
    const sim = new Simulation();
    const history = new History(sim);
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Old' });
    history.execute({ kind: 'makeModule', area: at(0), name: 'Adder' });
    expect(sim.blocks.label(0, 0)).toBe('Adder');
    history.undo();
    expect(sim.blocks.label(0, 0)).toBe('Old');
  });

  it('refuses a module without a valid name', () => {
    const sim = new Simulation();
    expect(sim.check({ kind: 'makeModule', area: at(0), name: '' })).toEqual({
      reason: 'name_required',
      module: 1,
    });
    for (const name of [' x', 'tab\there']) {
      expect(sim.check({ kind: 'makeModule', area: at(0), name })).toEqual({
        reason: 'invalid_text',
      });
    }
  });

  it('never leaves a module without its name', () => {
    const sim = new Simulation();
    const adder = makeModule(sim, at(0), 'Adder');
    expect(sim.check({ kind: 'label', x: 0, y: 0, text: '' })).toEqual({
      reason: 'name_required',
      module: adder,
    });
    // Part of the source with its corner, but not the whole of it.
    const corner = { x: 0, y: 0, width: 1, height: 1 };
    expect(sim.check({ kind: 'removeArea', area: corner })).toEqual({
      reason: 'name_required',
      module: adder,
    });
    expect(sim.check({ kind: 'moveArea', area: corner, toX: 1, toY: 1, rotation: 0 })).toEqual({
      reason: 'name_required',
      module: adder,
    });
    // The whole source goes with its name.
    expect(sim.execute({ kind: 'removeArea', area: at(0) })).toBe(true);
  });

  it('refuses to rename a module to a name another one has, whatever the case', () => {
    const sim = new Simulation();
    const adder = makeModule(sim, at(0), 'Adder');
    const other = makeModule(sim, at(10), 'Gate');
    const rename = { kind: 'label', x: 10, y: 0, text: 'adder' } as const;
    expect(sim.check(rename)).toEqual({ reason: 'name_taken', module: adder });
    expect(sim.execute(rename)).toBe(false);
    expect(moduleName(sim.blocks, other)).toBe('Gate');
    expect(sim.check({ kind: 'makeModule', area: at(20), name: 'ADDER' })).toEqual({
      reason: 'name_taken',
      module: adder,
    });
  });

  it('lets a module keep its own name in another case, and labels elsewhere repeat it', () => {
    const sim = new Simulation();
    makeModule(sim, at(0), 'Adder');
    expect(sim.execute({ kind: 'label', x: 0, y: 0, text: 'ADDER' })).toBe(true);
    expect(sim.execute({ kind: 'label', x: 1, y: 1, text: 'ADDER' })).toBe(true);
    expect(sim.execute({ kind: 'label', x: 20, y: 5, text: 'Adder' })).toBe(true);
  });

  it('does not undo the dissolving of a module whose name has been taken since', () => {
    const sim = new Simulation();
    const history = new History(sim);
    history.execute({ kind: 'makeModule', area: at(0), name: 'Adder' });
    history.execute({ kind: 'dissolveModule', module: 1 });
    // Made by someone else (another player), so it is not in this history.
    makeModule(sim, at(10), 'Adder');
    expect(history.undo()).toBe(false);
    expect(history.stoppedAtChange).toBe(true);
    expect(sim.blocks.module(1)).toBeUndefined();
  });

  it('leaves out of a file a module without a name or with one another module has', () => {
    const file = JSON.stringify({
      rudaversion: 3,
      name: 'W',
      blocks: {},
      labels: [
        [0, 0, 'Adder'],
        [10, 0, 'adder'],
      ],
      modules: [
        [1, 0, 0, 3, 2],
        [2, 10, 0, 3, 2],
        [3, 20, 0, 3, 2],
      ],
    });
    expect(() => parseWorld(file)).toThrow();
    const { world } = repairWorld(file);
    expect([...world.modules].map(({ id }) => id)).toEqual([1]);
  });
});
