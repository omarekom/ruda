import { createBlock, Simulation, type Block } from '@ruda/core';
import { describe, expect, it } from 'vitest';
import { lineCells, lineCommand } from '../src/game/wireLine';

const free = (): boolean => true;
const noWire = (): boolean => false;
const wireAt =
  (wx: number, wy: number) =>
  (x: number, y: number): boolean =>
    x === wx && y === wy;
const takenAt =
  (...taken: [number, number][]) =>
  (x: number, y: number): boolean =>
    !taken.some(([tx, ty]) => tx === x && ty === y);

describe('wire lines', () => {
  it('runs along the axis the drag went further on', () => {
    expect(lineCells([0, 0], [3, 1], free, noWire)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    expect(lineCells([0, 0], [-1, -2], free, noWire)).toEqual([
      [0, 0],
      [0, -1],
      [0, -2],
    ]);
  });

  it('is horizontal on a tie', () => {
    expect(lineCells([0, 0], [2, 2], free, noWire)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
  });

  it('stops before the first cell that cannot take the wire', () => {
    expect(lineCells([0, 0], [5, 0], takenAt([3, 0]), noWire)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
  });

  it('draws on from a wire already there', () => {
    expect(lineCells([0, 0], [2, 0], takenAt([0, 0]), wireAt(0, 0))).toEqual([
      [1, 0],
      [2, 0],
    ]);
  });

  it('draws nothing from a cell taken by another block', () => {
    expect(lineCells([0, 0], [2, 0], takenAt([0, 0]), noWire)).toEqual([]);
  });

  it('lays the whole line as one paste', () => {
    const wire = createBlock('wire');
    const simulation = new Simulation();
    const command = lineCommand(lineCells([2, 1], [-1, 1], free, noWire), wire);
    expect(command).toMatchObject({ kind: 'paste', x: -1, y: 1 });
    expect(command && simulation.execute(command)).toBe(true);
    const types = [-1, 0, 1, 2, 3].map((x) => simulation.blocks.get(x, 1)?.type);
    expect(types).toEqual(['wire', 'wire', 'wire', 'wire', undefined]);
  });

  it('places a single cell with a plain place, and nothing without cells', () => {
    const block: Block = createBlock('wire');
    expect(lineCommand([[4, 5]], block)).toEqual({ kind: 'place', x: 4, y: 5, block });
    expect(lineCommand([], block)).toBeUndefined();
  });
});
