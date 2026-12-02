import { describe, expect, it } from 'vitest';
import {
  Axis,
  copyArea,
  createBlock,
  History,
  instanceRect,
  moduleFragment,
  parseWorld,
  placementsOf,
  rotateCell,
  rotateFragment,
  serializeWorld,
  Simulation,
  type Block,
  type BlockType,
  type Command,
  type Direction,
  type Fragment,
  type Rect,
  type Rotation,
} from '../src';
import {
  holdsPiston,
  labelTarget,
  moduleName,
  rotateBlock,
  sameName,
  sameStructure,
} from '../src/modules';
import { findBrokenPistons } from '../src/pistons';

/**
 * Random edits, area commands, undo, redo and ticks on a small world, checking after every
 * step what must always hold: copies match their source, every module has a name of its own,
 * the file round-trips strictly, the derived power matches a fresh simulation, an edit that is
 * refused or changes nothing leaves the world as it was, and redo right after undo restores it.
 */

const TYPES: readonly BlockType[] = [
  'stone',
  'wire',
  'lever',
  'torch',
  'delayer',
  'lamp',
  'crossing',
  'power_block',
  'button',
  'piston',
];
const SEEDS = 120;
const STEPS = 100;

/** A small deterministic generator (an LCG), so failures can be replayed by seed. */
function generator(seed: number): (n: number) => number {
  let state = seed >>> 0;
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}

/**
 * Copies follow their source. Pistons may move blocks inside a copy, so modules whose source
 * holds one are left out; borders stop pistons, so no other copy can be pushed into.
 */
function expectCopiesFollow(sim: Simulation): void {
  const world = sim.blocks;
  for (const source of world.modules) {
    if (holdsPiston(world, source)) continue;
    for (const placement of placementsOf(world, source.id)) {
      for (let dy = 0; dy < source.height; dy++) {
        for (let dx = 0; dx < source.width; dx++) {
          const from = world.get(source.x + dx, source.y + dy);
          const [rx, ry] = rotateCell(dx, dy, source.width, source.height, placement.rotation);
          const copy = world.get(placement.x + rx, placement.y + ry);
          const same =
            from === undefined
              ? copy === undefined
              : copy !== undefined && sameStructure(rotateBlock(from, placement.rotation), copy);
          expect(same, `module ${source.id} cell ${dx},${dy}`).toBe(true);
          const label = labelTarget(world, placement, dx, dy);
          if (label) expect(world.label(...label)).toBe(world.label(source.x + dx, source.y + dy));
        }
      }
    }
  }
}

/** A lever or a button somewhere in a copy, if there is one. */
function leverInCopy(sim: Simulation, next: (n: number) => number): [number, number] | undefined {
  const inputs: [number, number][] = [];
  for (const instance of sim.blocks.instances) {
    const rect = instanceRect(sim.blocks, instance);
    if (!rect) continue;
    sim.blocks.forEachInRect(
      rect.x,
      rect.y,
      rect.x + rect.width - 1,
      rect.y + rect.height - 1,
      (x, y, block) => {
        if (block.type === 'lever' || block.type === 'button') inputs.push([x, y]);
      },
    );
  }
  return inputs[next(inputs.length)];
}

/** Every module is named by the label in its corner, and no two share a name. */
function expectNamed(sim: Simulation): void {
  const names: string[] = [];
  for (const source of sim.blocks.modules) {
    const name = moduleName(sim.blocks, source.id);
    expect(name, `module ${source.id}`).toBeDefined();
    if (name === undefined) continue;
    expect(
      names.some((other) => sameName(other, name)),
      name,
    ).toBe(false);
    names.push(name);
  }
}

function expectConsistent(sim: Simulation): void {
  expect(findBrokenPistons(sim.blocks)).toEqual([]);
  expectCopiesFollow(sim);
  expectNamed(sim);
  const text = serializeWorld(sim.blocks, 'Property');
  const loaded = parseWorld(text).world;
  expect(serializeWorld(loaded, 'Property')).toBe(text);
  const fresh = new Simulation(loaded);
  sim.blocks.forEach((x, y, block) => {
    if (block.type !== 'wire' && block.type !== 'crossing') return;
    for (const axis of [Axis.Horizontal, Axis.Vertical]) {
      expect(sim.isChannelPowered(x, y, axis)).toBe(fresh.isChannelPowered(x, y, axis));
    }
  });
}

/**
 * Everything but state: what undo and redo must bring back exactly. A piston's head is state
 * too, since a piston comes back retracted and extends again on the next tick.
 */
function structure(sim: Simulation): string {
  const parts: string[] = [];
  sim.blocks.forEach((x, y, block) => {
    if (block.type === 'piston_head') return;
    const facing = 'facing' in block ? block.facing : '';
    const delay = block.type === 'delayer' ? block.line.length : '';
    parts.push(`${x},${y},${block.type},${facing},${delay}`);
  });
  sim.blocks.forEachLabel((x, y, text) => parts.push(`label ${x},${y},${text}`));
  for (const source of sim.blocks.modules) parts.push(`module ${JSON.stringify(source)}`);
  for (const instance of sim.blocks.instances) parts.push(`instance ${JSON.stringify(instance)}`);
  return parts.sort().join('|');
}

function expectUndoRedoRoundTrip(sim: Simulation, history: History): void {
  const before = structure(sim);
  if (!history.undo()) return;
  const undone = structure(sim);
  if (!history.redo()) return;
  expect(structure(sim)).toBe(before);
  expect(history.undo()).toBe(true);
  expect(structure(sim)).toBe(undone);
}

function randomCommand(
  sim: Simulation,
  next: (n: number) => number,
  clipboard: Fragment | undefined,
): Command | undefined {
  const size = 12;
  const cell = (): number => next(size);
  const rect = (): Rect => ({ x: cell(), y: cell(), width: 1 + next(5), height: 1 + next(5) });
  const rotation = (): Rotation => next(4) as Rotation;
  const modules = [...sim.blocks.modules];
  const module = modules[next(modules.length)];
  switch (next(12)) {
    case 0:
    case 1:
    case 2: {
      const type = TYPES[next(TYPES.length)] ?? 'stone';
      const block: Block = createBlock(type, next(4) as Direction);
      return { kind: 'place', x: cell(), y: cell(), block };
    }
    case 3:
      return next(2) === 0
        ? { kind: 'remove', x: cell(), y: cell() }
        : { kind: 'interact', x: cell(), y: cell() };
    case 4:
      return { kind: 'label', x: cell(), y: cell(), text: next(3) === 0 ? '' : `L${next(9)}` };
    case 5:
      return { kind: 'makeModule', area: rect(), name: `M${next(9)}` };
    case 6: {
      const fragment = module && moduleFragment(sim.blocks, module.id);
      return (
        fragment && {
          kind: 'paste',
          x: cell(),
          y: cell(),
          fragment: rotateFragment(fragment, rotation()),
        }
      );
    }
    case 7:
      return (
        clipboard && {
          kind: 'paste',
          x: cell(),
          y: cell(),
          fragment: rotateFragment(clipboard, rotation()),
        }
      );
    case 8:
      return { kind: 'moveArea', area: rect(), toX: cell(), toY: cell(), rotation: rotation() };
    case 9:
      return module && { kind: 'dissolveModule', module: module.id };
    case 10:
      return (
        module && { kind: 'describeModule', module: module.id, text: next(2) ? `D${next(5)}` : '' }
      );
    default:
      return { kind: 'removeArea', area: rect() };
  }
}

describe('modules under random edits', () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`keeps every rule with seed ${seed}`, () => {
      const next = generator(seed);
      const sim = new Simulation();
      const history = new History(sim);
      let clipboard: Fragment | undefined;
      for (let step = 0; step < STEPS; step++) {
        const roll = next(20);
        if (roll === 0) {
          // Copying a whole copy takes its pistons as they are, perhaps extended.
          const instances = [...sim.blocks.instances];
          const instance = instances[next(instances.length)];
          const rect = instance && instanceRect(sim.blocks, instance);
          clipboard = copyArea(
            sim.blocks,
            rect ?? { x: next(12), y: next(12), width: 4, height: 3 },
          );
        } else if (roll === 1) {
          expectUndoRedoRoundTrip(sim, history);
        } else if (roll === 2) {
          history.undo();
        } else if (roll === 3) {
          sim.step(1 + next(3));
        } else if (roll === 4) {
          // A copy's own input, so its pistons push where the source's do not.
          const lever = leverInCopy(sim, next);
          if (lever) sim.execute({ kind: 'interact', x: lever[0], y: lever[1] });
          sim.step(1 + next(3));
        } else {
          const command = randomCommand(sim, next, clipboard);
          if (!command) continue;
          const refused = sim.check(command) !== undefined;
          const before = serializeWorld(sim.blocks, 'Property');
          const applied = history.execute(command);
          if (refused) expect(applied).toBe(false);
          if (!applied) expect(serializeWorld(sim.blocks, 'Property')).toBe(before);
        }
        expectConsistent(sim);
      }
    });
  }
});
