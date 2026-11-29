import {
  emitsPower,
  hasDelay,
  inputsOf,
  interactWith,
  sameBlock,
  tickBlock,
  type Block,
} from './blocks';
import type { Command } from './commands';
import {
  Axis,
  cellFromKey,
  cellKey,
  DIRECTIONS,
  isInWorld,
  offset,
  opposite,
  type Direction,
} from './coords';
import {
  channelKey,
  channelSides,
  channelsOf,
  Networks,
  type Channel,
  type Network,
} from './networks';
import { isValidLabel } from './labels';
import { isPlaceable, pistonPartner, planPiston, type BlockMove, type PistonPlan } from './pistons';
import { World, type ReadonlyWorld } from './world';

/** A block that changed its state during a tick, e.g. a torch going out or a piston extending. */
export interface BlockChange {
  readonly x: number;
  readonly y: number;
  readonly before: Block;
  readonly after: Block;
}

/**
 * Owns a world and advances it in discrete ticks. Commands are applied between ticks and
 * zero-delay parts settle immediately; blocks with a delay (torch, delayer, button) change
 * on ticks. Only those whose next tick may differ are evaluated.
 */
export class Simulation {
  private readonly world: World;
  private readonly networks: Networks;
  private readonly pending = new Set<number>();
  private moves: BlockMove[] = [];
  private changes: BlockChange[] = [];
  private ticks = 0;

  constructor(world: World = new World()) {
    this.world = world;
    this.networks = new Networks(world);
    const channels: Channel[] = [];
    world.forEach((x, y, block) => {
      channels.push(...channelsOf(x, y, block));
      if (hasDelay(block)) this.pending.add(cellKey(x, y));
    });
    this.networks.build(channels);
  }

  get blocks(): ReadonlyWorld {
    return this.world;
  }

  get tickCount(): number {
    return this.ticks;
  }

  /** Blocks moved by pistons during the most recent tick. */
  get recentMoves(): readonly BlockMove[] {
    return this.moves;
  }

  /**
   * Blocks whose state changed during the most recent tick, pistons included (in their own
   * cell, before any push). Transient, like `recentMoves`; meant for sounds and effects.
   */
  get recentChanges(): readonly BlockChange[] {
    return this.changes;
  }

  /** True when further ticks would change nothing. */
  get isStable(): boolean {
    return this.pending.size === 0;
  }

  /** Applies a command; returns false if it was not applicable and changed nothing. */
  execute(command: Command): boolean {
    const { x, y } = command;
    if (!isInWorld(x, y)) return false;
    const current = this.world.get(x, y);
    switch (command.kind) {
      case 'place':
        if (current || !isPlaceable(command.block)) return false;
        this.edit(x, y, command.block);
        this.forgetMoves([cellKey(x, y)]);
        return true;
      case 'remove': {
        if (!current) return false;
        // The two halves of an extended piston are removed together.
        const partner = pistonPartner(this.world, x, y);
        this.edit(x, y, undefined);
        if (partner) this.edit(...partner, undefined);
        this.forgetMoves(partner ? [cellKey(x, y), cellKey(...partner)] : [cellKey(x, y)]);
        return true;
      }
      case 'interact': {
        const next = current && interactWith(current);
        if (!next) return false;
        this.edit(x, y, next);
        this.forgetMoves([cellKey(x, y)]);
        return true;
      }
      case 'label': {
        const text = command.text === '' ? undefined : command.text;
        if (text !== undefined && !isValidLabel(text)) return false;
        if (this.world.label(x, y) === text) return false;
        this.world.setLabel(x, y, text);
        return true;
      }
    }
  }

  step(ticks = 1): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** Steps until stable or until `maxTicks` have run; returns the number of ticks run. */
  runUntilStable(maxTicks: number): number {
    let run = 0;
    while (!this.isStable && run < maxTicks) {
      this.tick();
      run++;
    }
    return run;
  }

  isChannelPowered(x: number, y: number, axis: Axis): boolean {
    return this.networks.get(x, y, axis)?.powered ?? false;
  }

  /** Whether the neighbour on the given side sends power into the cell. */
  receivesPower(x: number, y: number, side: Direction): boolean {
    const [dx, dy] = offset(side);
    const nx = x + dx;
    const ny = y + dy;
    const neighbour = this.world.get(nx, ny);
    if (!neighbour) return false;
    const towardCell = opposite(side);
    return (
      emitsPower(neighbour, towardCell) ||
      (this.networks.atSide(nx, ny, towardCell)?.powered ?? false)
    );
  }

  isLampLit(x: number, y: number): boolean {
    return (
      this.world.get(x, y)?.type === 'lamp' &&
      DIRECTIONS.some((side) => this.receivesPower(x, y, side))
    );
  }

  private tick(): void {
    // Every block reads the settled state of the previous tick before anything changes.
    const changes: BlockChange[] = [];
    const plans: PistonPlan[] = [];
    const blocked: number[] = [];
    for (const key of this.pending) {
      const [x, y] = cellFromKey(key);
      const block = this.world.get(x, y);
      const next = block && tickBlock(block, (side) => this.receivesPower(x, y, side));
      if (!block || !next || sameBlock(block, next)) continue;
      if (next.type === 'piston') {
        const plan = planPiston(this.world, x, y, next);
        if (plan) plans.push(plan);
        else blocked.push(key);
      } else {
        changes.push({ x, y, before: block, after: next });
      }
    }
    this.pending.clear();

    this.applyStateChanges(changes);
    // A block that would change again with unchanged inputs (a delay line still shifting,
    // a button counting down) stays scheduled.
    for (const { x, y, after } of changes) {
      const next = tickBlock(after, (side) => this.receivesPower(x, y, side));
      if (next && !sameBlock(after, next)) this.pending.add(cellKey(x, y));
    }

    this.moves = [];
    this.changes = changes;
    const unblocked = withoutConflicts(plans);
    for (const plan of unblocked) {
      const before = this.world.get(plan.x, plan.y);
      if (before) changes.push({ x: plan.x, y: plan.y, before, after: plan.piston });
      this.applyPlan(plan);
    }
    for (const plan of plans) {
      if (!unblocked.includes(plan)) blocked.push(cellKey(plan.x, plan.y));
    }
    // Blocked pistons try again every tick until they can move or no longer want to.
    for (const key of blocked) this.pending.add(key);
    this.ticks++;
  }

  /**
   * Drops the last tick's moves into an edited cell, so the renderer does not keep animating
   * a block that is gone, e.g. the head of a piston broken while time is paused.
   */
  private forgetMoves(cells: readonly number[]): void {
    this.moves = this.moves.filter((move) => !cells.includes(cellKey(move.toX, move.toY)));
  }

  private applyStateChanges(changes: readonly BlockChange[]): void {
    const touched = new Set<Network>();
    for (const { x, y, before, after } of changes) {
      this.world.set(x, y, after);
      for (const side of DIRECTIONS) {
        if (emitsPower(before, side) === emitsPower(after, side)) continue;
        const [dx, dy] = offset(side);
        const network = this.networks.atSide(x + dx, y + dy, opposite(side));
        if (network) touched.add(network);
        this.markIfReads(x + dx, y + dy, opposite(side));
      }
    }
    for (const network of touched) {
      if (this.networks.refresh(network)) this.markReadersAround(network.channels);
    }
  }

  private applyPlan(plan: PistonPlan): void {
    for (const move of plan.moves) {
      if (move.block.type === 'piston_head') {
        // The head appears in front when extending and vanishes when retracting.
        if (plan.piston.extended) this.edit(move.toX, move.toY, move.block);
        else this.edit(move.fromX, move.fromY, undefined);
        this.moves.push(move);
      } else {
        const block = this.world.get(move.fromX, move.fromY) ?? move.block;
        this.edit(move.fromX, move.fromY, undefined);
        this.edit(move.toX, move.toY, block);
        this.moves.push({ ...move, block });
      }
    }
    this.edit(plan.x, plan.y, plan.piston);
  }

  /** Replaces a cell and rebuilds every network the cell touches. */
  private edit(x: number, y: number, block: Block | undefined): void {
    const affected = new Set<Network>();
    for (const channel of channelsOf(x, y, this.world.get(x, y))) {
      const network = this.networks.get(channel.x, channel.y, channel.axis);
      if (network) affected.add(network);
    }
    for (const side of DIRECTIONS) {
      const [dx, dy] = offset(side);
      const network = this.networks.atSide(x + dx, y + dy, opposite(side));
      if (network) affected.add(network);
    }

    const wasPowered = new Map<number, boolean>();
    for (const network of affected) {
      for (const c of network.channels)
        wasPowered.set(channelKey(c.x, c.y, c.axis), network.powered);
    }
    const seeds = this.networks.dissolve(affected);

    this.world.set(x, y, block);
    seeds.push(...channelsOf(x, y, block));
    for (const network of this.networks.build(seeds)) {
      const changed = network.channels.filter(
        (c) => (wasPowered.get(channelKey(c.x, c.y, c.axis)) ?? false) !== network.powered,
      );
      this.markReadersAround(changed);
    }

    if (block && hasDelay(block)) this.pending.add(cellKey(x, y));
    for (const side of DIRECTIONS) {
      const [dx, dy] = offset(side);
      this.markIfReads(x + dx, y + dy, opposite(side));
    }
  }

  private markReadersAround(channels: readonly Channel[]): void {
    for (const channel of channels) {
      const block = this.world.get(channel.x, channel.y);
      if (!block) continue;
      for (const side of channelSides(block, channel.axis)) {
        const [dx, dy] = offset(side);
        this.markIfReads(channel.x + dx, channel.y + dy, opposite(side));
      }
    }
  }

  /** Schedules the block at (x, y) if it reads power from the given side. */
  private markIfReads(x: number, y: number, side: Direction): void {
    const block = this.world.get(x, y);
    if (block && inputsOf(block).includes(side)) this.pending.add(cellKey(x, y));
  }
}

/** Drops every plan that claims a cell another plan also claims. */
function withoutConflicts(plans: readonly PistonPlan[]): PistonPlan[] {
  const claimCount = new Map<number, number>();
  for (const plan of plans) {
    for (const cell of plan.claims) claimCount.set(cell, (claimCount.get(cell) ?? 0) + 1);
  }
  return plans.filter((plan) => plan.claims.every((cell) => claimCount.get(cell) === 1));
}
