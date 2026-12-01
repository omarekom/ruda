import { describe, expect, it } from 'vitest';
import { History, moduleName, Simulation, type Rect } from '../src';

function makeModule(sim: Simulation, area: Rect, name?: string): number {
  const id = sim.blocks.nextModuleId;
  if (name !== undefined) sim.execute({ kind: 'label', x: area.x, y: area.y, text: name });
  expect(sim.execute({ kind: 'makeModule', area })).toBe(true);
  return id;
}

const at = (x: number): Rect => ({ x, y: 0, width: 3, height: 2 });

describe('module names', () => {
  it('refuses to rename a module to a name another one has, whatever the case', () => {
    const sim = new Simulation();
    const adder = makeModule(sim, at(0), 'Adder');
    const other = makeModule(sim, at(10), 'Gate');
    const rename = { kind: 'label', x: 10, y: 0, text: 'adder' } as const;
    expect(sim.check(rename)).toEqual({ reason: 'name_taken', module: adder });
    expect(sim.execute(rename)).toBe(false);
    expect(moduleName(sim.blocks, other)).toBe('Gate');
  });

  it('lets a module keep its own name in another case, and labels elsewhere repeat it', () => {
    const sim = new Simulation();
    makeModule(sim, at(0), 'Adder');
    expect(sim.execute({ kind: 'label', x: 0, y: 0, text: 'ADDER' })).toBe(true);
    expect(sim.execute({ kind: 'label', x: 1, y: 1, text: 'ADDER' })).toBe(true);
    expect(sim.execute({ kind: 'label', x: 20, y: 5, text: 'Adder' })).toBe(true);
  });

  it('refuses to make a module whose corner label names another module', () => {
    const sim = new Simulation();
    const adder = makeModule(sim, at(0), 'Adder');
    sim.execute({ kind: 'label', x: 10, y: 0, text: 'Adder' });
    expect(sim.check({ kind: 'makeModule', area: at(10) })).toEqual({
      reason: 'name_taken',
      module: adder,
    });
  });

  it('refuses a paste that would name an unnamed module after another', () => {
    const sim = new Simulation();
    const adder = makeModule(sim, at(0), 'Adder');
    makeModule(sim, at(10));
    const fragment = {
      width: 1,
      height: 1,
      blocks: [],
      labels: [[0, 0, 'Adder']],
      instances: [],
    } as const;
    expect(sim.check({ kind: 'paste', x: 10, y: 0, fragment })).toEqual({
      reason: 'name_taken',
      module: adder,
    });
  });

  it('does not undo the end of a module whose name has been taken since', () => {
    const sim = new Simulation();
    const history = new History(sim);
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Adder' });
    history.execute({ kind: 'makeModule', area: at(0) });
    const adder = sim.blocks.nextModuleId - 1;
    history.execute({ kind: 'removeModule', module: adder });
    sim.execute({ kind: 'label', x: 10, y: 0, text: 'Adder' });
    // Made by someone else (another player), so it is not in this history.
    sim.execute({ kind: 'makeModule', area: at(10) });
    expect(history.undo()).toBe(false);
    expect(history.stoppedAtChange).toBe(true);
    expect(sim.blocks.module(adder)).toBeUndefined();
  });
});
