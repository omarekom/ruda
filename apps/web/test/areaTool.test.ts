import {
  createBlock,
  moduleFragment,
  Simulation,
  type Fragment,
  type Rect,
  type Refusal,
} from '@ruda/core';
import { describe, expect, it } from 'vitest';
import { AreaTool } from '../src/game/areaTool';
import { clipboardFor, copyToClipboard } from '../src/game/clipboard';
import { createHotbarState } from '../src/game/hotbar';

function toolFor(
  simulation: Simulation,
  refuse: (refusal: Refusal) => void = () => undefined,
  nameModule: (area: Rect) => void = () => undefined,
  touch = false,
): AreaTool {
  return new AreaTool({
    world: simulation.blocks,
    hotbar: createHotbarState(),
    revision: () => simulation.tickCount,
    check: (command) => simulation.check(command),
    refuse,
    execute: (command) => simulation.execute(command),
    nameModule,
    notify: () => undefined,
    cellSize: () => 32,
    viewCenter: () => [0, 0],
    shiftHeld: () => false,
    touch: () => touch,
  });
}

describe('AreaTool', () => {
  it('asks for the name of a new module, unless something else stands in the way', () => {
    const simulation = new Simulation();
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 2, height: 2 },
      name: 'A',
    });
    const refusals: Refusal[] = [];
    const named: Rect[] = [];
    const tool = toolFor(
      simulation,
      (refusal) => refusals.push(refusal),
      (area) => named.push(area),
    );
    tool.select({ x: 1, y: 1, width: 3, height: 1 });
    tool.run('module');
    expect(refusals).toEqual([{ reason: 'overlap' }]);
    // A corner label another module has as its name can still be typed over.
    simulation.execute({ kind: 'label', x: 5, y: 5, text: 'A' });
    tool.select({ x: 5, y: 5, width: 2, height: 1 });
    tool.run('module');
    expect(named).toEqual([{ x: 5, y: 5, width: 2, height: 1 }]);
  });

  it('turns a selection with an odd difference of sides in place, without wandering off', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
    const tool = toolFor(simulation);
    tool.press(0.5, 0.5, true);
    tool.dragTo(1.5, 0.5);
    tool.release();
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 2, height: 1 });
    for (let turn = 0; turn < 4; turn++) tool.rotate();
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 2, height: 1 });
    expect(simulation.blocks.get(0, 0)).toEqual(createBlock('stone'));
  });

  it('moves an empty selection', () => {
    const tool = toolFor(new Simulation());
    tool.press(0.5, 0.5, true);
    tool.release();
    tool.press(0.5, 0.5, false);
    tool.dragTo(3.5, 2.5);
    tool.release();
    expect(tool.selection).toEqual({ x: 3, y: 2, width: 1, height: 1 });
  });

  it('lets go of the selection on a press outside it, and selects anew with Shift', () => {
    const tool = toolFor(new Simulation());
    tool.press(0.5, 0.5, true);
    tool.dragTo(2.5, 2.5);
    tool.release();
    tool.press(1.5, 1.5, true);
    tool.release();
    expect(tool.selection).toEqual({ x: 1, y: 1, width: 1, height: 1 });
    tool.press(5.5, 5.5, false);
    tool.dragTo(7.5, 7.5);
    tool.release();
    expect(tool.selection).toBeUndefined();
  });

  it('keeps a drag following the cursor while the view scrolls under it', () => {
    const tool = toolFor(new Simulation());
    tool.press(0.5, 0.5, true);
    // Edge scrolling moves the world under a cursor that stays still: only hover is called.
    tool.hover([4.5, 2.5]);
    tool.release();
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 5, height: 3 });
  });

  it('does not move a selection when the input is taken away mid-move', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
    const tool = toolFor(simulation);
    tool.press(0.5, 0.5, true);
    tool.release();
    tool.press(0.5, 0.5, false);
    tool.dragTo(3.5, 0.5);
    tool.interrupt();
    expect(simulation.blocks.get(0, 0)).toEqual(createBlock('stone'));
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('lets go of an empty paste on a click, and throws a paste away with Delete', () => {
    const simulation = new Simulation();
    const tool = toolFor(simulation);
    copyToClipboard(
      { width: 2, height: 2, blocks: [], labels: [], instances: [] },
      simulation.blocks,
    );
    tool.startPaste();
    tool.press(0.5, 0.5, false);
    expect(tool.pasting).toBe(false);
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 2, height: 2 });
    tool.startPaste();
    tool.run('delete');
    expect(tool.pasting).toBe(false);
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 2, height: 2 });
  });

  it('keeps a module in hand for placing copy after copy', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 1, height: 1 },
      name: 'M1',
    });
    const tool = toolFor(simulation);
    tool.startModule(1);
    tool.press(3.5, 0.5, false);
    tool.release();
    tool.press(5.5, 0.5, false);
    tool.release();
    expect(tool.holdingModule).toBe(true);
    expect([...simulation.blocks.instances]).toHaveLength(2);
    expect(tool.selection).toBeUndefined();
    tool.cancel();
    expect(tool.pasting).toBe(false);
  });

  it('places a module once by touch, where it waits in the view, and selects the copy', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 3, y: 0, block: createBlock('stone') });
    simulation.execute({
      kind: 'makeModule',
      area: { x: 3, y: 0, width: 1, height: 1 },
      name: 'M1',
    });
    const tool = toolFor(simulation, undefined, undefined, true);
    tool.startModule(1);
    // A point elsewhere does not matter: it waits in the middle of the view, at (0, 0).
    tool.hover([5.5, 5.5]);
    tool.run('place');
    expect([...simulation.blocks.instances]).toHaveLength(1);
    expect(tool.pasting).toBe(false);
    expect(tool.selection).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('keeps the emptied area selected after a cut by touch, so Paste is at hand', () => {
    for (const touch of [false, true]) {
      const simulation = new Simulation();
      simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
      const tool = toolFor(simulation, undefined, undefined, touch);
      tool.press(0.5, 0.5, true);
      tool.release();
      tool.run('cut');
      expect(simulation.blocks.get(0, 0)).toBeUndefined();
      expect(clipboardFor(simulation.blocks)?.blocks).toHaveLength(1);
      expect(tool.selection).toEqual(touch ? { x: 0, y: 0, width: 1, height: 1 } : undefined);
    }
  });

  it('leaves the clipboard alone when cutting is refused', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 1, height: 1 },
      name: 'M2',
    });
    const fragment = moduleFragmentOf(simulation);
    simulation.execute({ kind: 'paste', x: 3, y: 0, fragment });
    const before = { width: 7, height: 7, blocks: [], labels: [], instances: [] };
    copyToClipboard(before, simulation.blocks);
    const tool = toolFor(simulation);
    tool.press(0.5, 0.5, true);
    tool.release();
    // The source is used by a copy, so it cannot be cut away.
    tool.run('cut');
    expect(clipboardFor(simulation.blocks)).toBe(before);
    expect(simulation.blocks.get(0, 0)).toEqual(createBlock('stone'));
  });
});

function moduleFragmentOf(simulation: Simulation): Fragment {
  const fragment = moduleFragment(simulation.blocks, 1);
  if (!fragment) throw new Error('No module');
  return fragment;
}

describe('a module in hand', () => {
  it('follows its source and is let go of once the module is gone', () => {
    const simulation = new Simulation();
    simulation.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 2, height: 1 },
      name: 'M3',
    });
    const tool = toolFor(simulation);
    tool.startModule(1);
    simulation.execute({ kind: 'place', x: 1, y: 0, block: createBlock('lamp') });
    tool.edited();
    tool.hover([5.5, 5.5]);
    expect(tool.overlay(0)?.ghost?.fragment.blocks).toHaveLength(2);
    simulation.execute({ kind: 'removeArea', area: { x: 0, y: 0, width: 2, height: 1 } });
    tool.edited();
    expect(tool.holdingModule).toBe(false);
  });
});

describe('growing a selection to whole copies', () => {
  it('selects a whole copy at once when the press is on it, not first the cell', () => {
    const simulation = new Simulation();
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 3, height: 2 },
      name: 'M5',
    });
    const fragment = moduleFragment(simulation.blocks, 1);
    if (!fragment) throw new Error('No module');
    simulation.execute({ kind: 'paste', x: 10, y: 10, fragment });
    const tool = toolFor(simulation);
    tool.press(11.5, 11.5, true);
    const copy = { x: 10, y: 10, width: 3, height: 2 };
    expect(tool.selection).toEqual(copy);
    expect(tool.overlay(16)?.selection?.shown).toEqual(copy);
  });

  it('glides from a selected copy to a cell selected away from it', () => {
    const simulation = new Simulation();
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 3, height: 2 },
      name: 'M6',
    });
    const fragment = moduleFragment(simulation.blocks, 1);
    if (!fragment) throw new Error('No module');
    simulation.execute({ kind: 'paste', x: 10, y: 10, fragment });
    const tool = toolFor(simulation);
    tool.press(11.5, 11.5, true);
    tool.release();
    tool.overlay(16);
    tool.press(20.5, 20.5, true);
    const shown = tool.overlay(16)?.selection?.shown;
    expect(tool.selection).toEqual({ x: 20, y: 20, width: 1, height: 1 });
    // On its way from the copy to the cell, not there yet.
    expect(shown?.x).toBeGreaterThan(10);
    expect(shown?.x).toBeLessThan(20);
  });

  it('says so when the copies make it too large', () => {
    const simulation = new Simulation();
    simulation.execute({
      kind: 'makeModule',
      area: { x: 0, y: 0, width: 200, height: 1 },
      name: 'M4',
    });
    const fragment = moduleFragment(simulation.blocks, 1);
    if (!fragment) throw new Error('No module');
    simulation.execute({ kind: 'paste', x: 0, y: 5, fragment });
    simulation.execute({ kind: 'paste', x: 150, y: 7, fragment });
    const refused: string[] = [];
    const tool = toolFor(simulation, (refusal) => refused.push(refusal.reason));
    tool.press(100.5, 5.5, true);
    tool.dragTo(160.5, 7.5);
    tool.release();
    expect(tool.selection).toEqual({ x: 0, y: 5, width: 350, height: 3 });
    expect(refused).toEqual(['outside']);
  });
});
