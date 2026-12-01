import { createBlock, moduleFragment, rotateFragment, Simulation } from '@ruda/core';
import { describe, expect, it } from 'vitest';
import { moduleBoxes } from '../src/renderer/areas';

/** Module 1 (2 × 1) at the origin, with a turned copy inside module 2 and a copy of that. */
function nestedWorld(): Simulation {
  const sim = new Simulation();
  sim.execute({ kind: 'place', x: 0, y: 0, block: createBlock('stone') });
  sim.execute({ kind: 'makeModule', area: { x: 0, y: 0, width: 2, height: 1 }, name: 'M1' });
  const inner = moduleFragment(sim.blocks, 1);
  if (!inner) throw new Error('No module');
  sim.execute({ kind: 'paste', x: 11, y: 0, fragment: rotateFragment(inner, 1) });
  sim.execute({ kind: 'makeModule', area: { x: 10, y: 0, width: 3, height: 3 }, name: 'M2' });
  const outer = moduleFragment(sim.blocks, 2);
  if (!outer) throw new Error('No module');
  sim.execute({ kind: 'paste', x: 20, y: 0, fragment: outer });
  return sim;
}

describe('moduleBoxes', () => {
  it('frames every source and copy, nested copies included', () => {
    const boxes = moduleBoxes(nestedWorld().blocks, { x: 0, y: 0, width: 40, height: 40 }).map(
      ({ module, rect: { x, y, width, height }, source }) => ({
        module,
        rect: { x, y, width, height },
        source,
      }),
    );
    expect(boxes).toEqual(
      expect.arrayContaining([
        { module: 1, rect: { x: 0, y: 0, width: 2, height: 1 }, source: true },
        { module: 1, rect: { x: 11, y: 0, width: 1, height: 2 }, source: false },
        { module: 1, rect: { x: 21, y: 0, width: 1, height: 2 }, source: false },
        { module: 2, rect: { x: 10, y: 0, width: 3, height: 3 }, source: true },
        { module: 2, rect: { x: 20, y: 0, width: 3, height: 3 }, source: false },
      ]),
    );
    expect(boxes).toHaveLength(5);
  });

  it('leaves out what lies outside the view', () => {
    const boxes = moduleBoxes(nestedWorld().blocks, { x: 15, y: 0, width: 10, height: 10 });
    expect(boxes.map(({ rect }) => rect.x).sort((a, b) => a - b)).toEqual([20, 21]);
  });
});
