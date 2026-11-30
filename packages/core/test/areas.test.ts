import { describe, expect, it } from 'vitest';
import {
  copyArea,
  createBlock,
  Direction,
  History,
  rotateCell,
  rotateFragment,
  Simulation,
  type Rotation,
} from '../src';
import { unrotateCell } from '../src/coords';
import { simulationFrom } from './helpers';

const stone = createBlock('stone');

describe('turning cells', () => {
  it('turns an area clockwise and back', () => {
    const rotations: Rotation[] = [0, 1, 2, 3];
    for (const rotation of rotations) {
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 3; dx++) {
          const [rx, ry] = rotateCell(dx, dy, 3, 2, rotation);
          expect(unrotateCell(rx, ry, 3, 2, rotation)).toEqual([dx, dy]);
        }
      }
    }
    // The top left corner of a 3 × 2 area goes to the top right of the 2 × 3 one.
    expect(rotateCell(0, 0, 3, 2, 1)).toEqual([1, 0]);
  });
});

describe('copy and paste', () => {
  it('pastes blocks with their state and labels', () => {
    const sim = simulationFrom('l-o');
    sim.execute({ kind: 'label', x: 0, y: 0, text: 'Lamp' });
    const fragment = copyArea(sim.blocks, { x: 0, y: 0, width: 3, height: 1 });
    expect(sim.execute({ kind: 'paste', x: 0, y: 2, fragment })).toBe(true);
    expect(sim.blocks.get(0, 2)).toEqual({ type: 'lever', on: true });
    expect(sim.isLampLit(2, 2)).toBe(true);
    expect(sim.blocks.label(0, 2)).toBe('Lamp');
  });

  it('refuses to paste over a taken cell', () => {
    const sim = simulationFrom('S.S');
    const fragment = copyArea(sim.blocks, { x: 0, y: 0, width: 1, height: 1 });
    expect(sim.check({ kind: 'paste', x: 2, y: 0, fragment })).toEqual({ reason: 'occupied' });
    expect(sim.execute({ kind: 'paste', x: 1, y: 0, fragment })).toBe(true);
  });

  it('turns a fragment with its blocks', () => {
    const sim = new Simulation();
    sim.execute({ kind: 'place', x: 0, y: 0, block: createBlock('torch', Direction.East) });
    sim.execute({ kind: 'place', x: 1, y: 0, block: stone });
    const fragment = rotateFragment(copyArea(sim.blocks, { x: 0, y: 0, width: 2, height: 1 }), 1);
    expect(fragment).toMatchObject({ width: 1, height: 2 });
    expect(fragment.blocks).toContainEqual([
      0,
      0,
      { type: 'torch', facing: Direction.South, lit: false },
    ]);
    expect(fragment.blocks).toContainEqual([0, 1, stone]);
  });

  it('copies a piston whose head sticks out as retracted', () => {
    const sim = simulationFrom('#p');
    sim.step(2);
    expect(sim.blocks.get(2, 0)?.type).toBe('piston_head');
    const fragment = copyArea(sim.blocks, { x: 1, y: 0, width: 1, height: 1 });
    expect(fragment.blocks).toEqual([
      [0, 0, { type: 'piston', facing: Direction.East, extended: false }],
    ]);
  });
});

describe('area edits', () => {
  it('removes an area in one step that undo puts back', () => {
    const sim = simulationFrom('S-S\nL.o');
    sim.execute({ kind: 'label', x: 1, y: 1, text: 'Hi' });
    const history = new History(sim);
    expect(history.execute({ kind: 'removeArea', area: { x: 0, y: 0, width: 3, height: 2 } })).toBe(
      true,
    );
    expect(sim.blocks.blockCount).toBe(0);
    expect(sim.blocks.labelCount).toBe(0);
    history.undo();
    expect(sim.blocks.blockCount).toBe(5);
    expect(sim.blocks.label(1, 1)).toBe('Hi');
    history.redo();
    expect(sim.blocks.blockCount).toBe(0);
  });

  it('moves an area onto part of itself', () => {
    const sim = simulationFrom('SS');
    const history = new History(sim);
    const area = { x: 0, y: 0, width: 2, height: 1 };
    expect(history.execute({ kind: 'moveArea', area, toX: 1, toY: 0, rotation: 0 })).toBe(true);
    expect(sim.blocks.get(0, 0)).toBeUndefined();
    expect(sim.blocks.get(2, 0)).toEqual(stone);
    history.undo();
    expect(sim.blocks.get(0, 0)).toEqual(stone);
    expect(sim.blocks.get(2, 0)).toBeUndefined();
  });

  it('turns an area in place about its corner', () => {
    const sim = simulationFrom('>S');
    const area = { x: 0, y: 0, width: 2, height: 1 };
    expect(sim.execute({ kind: 'moveArea', area, toX: 0, toY: 0, rotation: 1 })).toBe(true);
    expect(sim.blocks.get(0, 0)).toMatchObject({ type: 'torch', facing: Direction.South });
    expect(sim.blocks.get(0, 1)).toEqual(stone);
    expect(sim.blocks.get(1, 0)).toBeUndefined();
  });

  it('refuses to move an area where it does not fit', () => {
    const sim = simulationFrom('S.S');
    const area = { x: 0, y: 0, width: 1, height: 1 };
    expect(sim.execute({ kind: 'moveArea', area, toX: 2, toY: 0, rotation: 0 })).toBe(false);
    expect(sim.blocks.get(0, 0)).toEqual(stone);
  });

  it('refuses areas larger than allowed', () => {
    const sim = new Simulation();
    expect(sim.check({ kind: 'removeArea', area: { x: 0, y: 0, width: 257, height: 1 } })).toEqual({
      reason: 'outside',
    });
  });
});
