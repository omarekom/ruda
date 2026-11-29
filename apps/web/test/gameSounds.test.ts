import { createBlock, Direction, type Block, type BlockChange } from '@ruda/core';
import { describe, expect, it } from 'vitest';
import {
  changeSound,
  CircuitSounds,
  commandSound,
  crowdGain,
  stereoPan,
  zoomGain,
} from '../src/game/gameSounds';

const change = (x: number, y: number, before: Block, after: Block): BlockChange => ({
  x,
  y,
  before,
  after,
});
const torch = (lit: boolean): Block => ({ type: 'torch', facing: Direction.East, lit });
const piston = (extended: boolean): Block => ({ type: 'piston', facing: Direction.East, extended });
const view = { minX: 0, minY: 0, maxX: 9, maxY: 9 };

describe('commandSound', () => {
  it('places and breaks solid blocks differently from flat ones', () => {
    const stone = createBlock('stone');
    const wire = createBlock('wire');
    const place = { kind: 'place', x: 0, y: 0, block: stone } as const;
    expect(commandSound(place, undefined, stone)).toEqual({ sound: 'place', pitch: 1 });
    expect(commandSound({ ...place, block: wire }, undefined, wire)?.sound).toBe('placeFlat');
    const remove = { kind: 'remove', x: 0, y: 0 } as const;
    expect(commandSound(remove, stone, undefined)).toEqual({ sound: 'break', pitch: 1 });
    expect(commandSound(remove, wire, undefined)?.pitch).toBeGreaterThan(1);
  });

  it('flips levers up and down, presses buttons and tunes delayers by their delay', () => {
    const interact = { kind: 'interact', x: 0, y: 0 } as const;
    const lever = (on: boolean): Block => ({ type: 'lever', on });
    expect(commandSound(interact, lever(false), lever(true))?.sound).toBe('leverOn');
    expect(commandSound(interact, lever(true), lever(false))?.sound).toBe('leverOff');
    const button: Block = { type: 'button', remaining: 10 };
    expect(commandSound(interact, button, button)?.sound).toBe('buttonPress');
    const delayer = (length: number): Block => ({
      type: 'delayer',
      facing: Direction.East,
      line: Array<boolean>(length).fill(false),
    });
    const short = commandSound(interact, delayer(1), delayer(2));
    const long = commandSound(interact, delayer(3), delayer(4));
    expect(long?.pitch).toBeGreaterThan(short?.pitch ?? Infinity);
  });
});

describe('changeSound', () => {
  it('sounds torches, pistons and buttons popping back up', () => {
    expect(changeSound(change(0, 0, torch(false), torch(true)))).toBe('torchOn');
    expect(changeSound(change(0, 0, torch(true), torch(false)))).toBe('torchOff');
    expect(changeSound(change(0, 0, piston(false), piston(true)))).toBe('pistonOut');
    expect(changeSound(change(0, 0, piston(true), piston(false)))).toBe('pistonIn');
    const button = (remaining: number): Block => ({ type: 'button', remaining });
    expect(changeSound(change(0, 0, button(1), button(0)))).toBe('buttonRelease');
    expect(changeSound(change(0, 0, button(5), button(4)))).toBeUndefined();
  });

  it('leaves delayers shifting their signal silent', () => {
    const delayer = (line: boolean[]): Block => ({ type: 'delayer', facing: Direction.East, line });
    expect(
      changeSound(change(0, 0, delayer([false, true]), delayer([true, true]))),
    ).toBeUndefined();
  });
});

describe('CircuitSounds', () => {
  it('gathers each sound once, from the blocks in view only', () => {
    const sounds = new CircuitSounds();
    sounds.gather(
      [
        change(1, 1, torch(false), torch(true)),
        change(3, 1, torch(false), torch(true)),
        change(20, 1, torch(false), torch(true)),
        change(5, 5, piston(false), piston(true)),
      ],
      view,
    );
    expect(sounds.take()).toEqual([
      { sound: 'torchOn', count: 2, x: 2.5 },
      { sound: 'pistonOut', count: 1, x: 5.5 },
    ]);
    expect(sounds.take()).toEqual([]);
  });
});

describe('loudness', () => {
  it('fades circuits out as the view zooms out', () => {
    expect(zoomGain(96)).toBe(1);
    expect(zoomGain(80)).toBeLessThan(1);
    // Every zoom step lowers it by the same amount, with no sudden drop.
    expect(zoomGain(48) - zoomGain(24)).toBeCloseTo(zoomGain(24) - zoomGain(12));
    expect(zoomGain(32)).toBeGreaterThan(0.5);
    expect(zoomGain(8)).toBe(0);
    expect(zoomGain(4)).toBe(0);
  });

  it('grows only slowly with the number of blocks, up to a limit', () => {
    expect(crowdGain(1)).toBe(1);
    expect(crowdGain(2)).toBeGreaterThan(1);
    expect(crowdGain(10_000)).toBe(2);
  });

  it('pans by the position on screen', () => {
    expect(stereoPan(500, 1000)).toBe(0);
    expect(stereoPan(0, 1000)).toBeLessThan(0);
    expect(stereoPan(1000, 1000)).toBeGreaterThan(0);
    expect(stereoPan(5000, 1000)).toBe(stereoPan(1000, 1000));
  });
});
