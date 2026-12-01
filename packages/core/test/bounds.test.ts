import { describe, expect, it } from 'vitest';
import { contentBounds, World } from '../src';

describe('contentBounds', () => {
  it('is undefined for an empty world', () => {
    expect(contentBounds(new World())).toBeUndefined();
  });

  it('takes in blocks and the cells labels start in', () => {
    const world = new World();
    world.set(-2, 3, { type: 'stone' });
    world.setLabel(4, -1, 'note');
    expect(contentBounds(world)).toEqual({ x: -2, y: -1, width: 7, height: 5 });
  });

  it('takes in whole module areas and turned copies, empty cells too', () => {
    const world = new World();
    world.setModule({ id: 1, x: 0, y: 0, width: 3, height: 2 });
    // Turned a quarter, the copy is 2 wide and 3 high.
    world.setInstance({ id: 1, module: 1, x: 10, y: 10, rotation: 1 });
    expect(contentBounds(world)).toEqual({ x: 0, y: 0, width: 12, height: 13 });
  });
});
