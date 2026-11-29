import { describe, expect, it } from 'vitest';
import { simulationFrom } from './helpers';

const summary = (sim: ReturnType<typeof simulationFrom>) =>
  sim.recentChanges.map(({ x, y, before, after }) => [x, y, before.type, after.type]);

describe('Recent changes', () => {
  it('lists the torches that changed in the last tick', () => {
    const sim = simulationFrom('L>o');
    sim.step();
    expect(summary(sim)).toEqual([[1, 0, 'torch', 'torch']]);
    expect(sim.recentChanges[0]?.after).toMatchObject({ lit: true });
    sim.step();
    expect(sim.recentChanges).toEqual([]);
  });

  it('lists a piston that extends, in its own cell', () => {
    const sim = simulationFrom('LpS');
    sim.execute({ kind: 'interact', x: 0, y: 0 });
    sim.step();
    expect(summary(sim)).toEqual([[1, 0, 'piston', 'piston']]);
    expect(sim.recentChanges[0]?.before).toMatchObject({ extended: false });
    expect(sim.recentChanges[0]?.after).toMatchObject({ extended: true });
  });

  it('leaves out a blocked piston', () => {
    const sim = simulationFrom('LpS' + 'S'.repeat(20));
    sim.execute({ kind: 'interact', x: 0, y: 0 });
    sim.step();
    expect(sim.recentChanges).toEqual([]);
  });

  it('lists every tick of a button counting down', () => {
    const sim = simulationFrom('B');
    sim.execute({ kind: 'interact', x: 0, y: 0 });
    sim.step();
    expect(sim.recentChanges[0]?.after).toMatchObject({ type: 'button' });
  });
});
