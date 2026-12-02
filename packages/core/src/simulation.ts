import {
  emitsPower,
  hasDelay,
  inputsOf,
  interactWith,
  sameBlock,
  tickBlock,
  type Block,
} from './blocks';
import {
  checkPatch,
  makeModulePatch,
  movePatch,
  pastePatch,
  dissolveModulePatch,
  removePatch,
  type Patch,
  type PlacedBlock,
  type PlacedLabel,
  type Refusal,
  withCurrentInstances,
} from './areas';
import {
  isCellCommand,
  type AreaCommand,
  type CellCommand,
  type Command,
  type DescribeCommand,
} from './commands';
import {
  Axis,
  cellFromKey,
  cellKey,
  DIRECTIONS,
  isInWorld,
  offset,
  opposite,
  rectContains,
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
import { isValidDescription, isValidLabel } from './labels';
import {
  instanceAt,
  holdsPiston,
  instanceRect,
  moduleNamed,
  placementsOf,
  placementsThrough,
  sameStructure,
  sourceAt,
  syncCell,
  syncLabel,
  syncPlacement,
  type CellWriter,
} from './modules';
import { isPlaceable, pistonPartner, planPiston, type BlockMove, type PistonPlan } from './pistons';
import { World, type ModuleArea, type ReadonlyWorld } from './world';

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
  private applied: Patch | undefined;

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

  /**
   * The patch of the last area command that was applied, with every id settled; History keeps
   * it to undo and redo the command exactly.
   */
  get lastPatch(): Patch | undefined {
    return this.applied;
  }

  /** Why the command cannot be applied, or undefined if it can (it may still change nothing). */
  check(command: Command): Refusal | undefined {
    if (isCellCommand(command)) return this.checkCell(command);
    if (command.kind === 'describeModule') return this.checkDescription(command);
    const patch = this.patchFor(command);
    return 'reason' in patch ? patch : checkPatch(this.world, patch);
  }

  /** Applies a command; returns false if it was not applicable and changed nothing. */
  execute(command: Command): boolean {
    this.applied = undefined;
    if (isCellCommand(command)) {
      if (this.checkCell(command)) return false;
      return this.executeCell(command);
    }
    if (command.kind === 'describeModule') {
      const text = command.text === '' ? undefined : command.text;
      if (this.checkDescription(command) || this.world.description(command.module) === text) {
        return false;
      }
      this.world.setDescription(command.module, text);
      return true;
    }
    const patch = this.patchFor(command);
    if ('reason' in patch || checkPatch(this.world, patch) || isEmptyPatch(patch)) return false;
    this.applyPatch(patch);
    this.applied = this.settled(patch);
    return true;
  }

  private checkDescription({ module, text }: DescribeCommand): Refusal | undefined {
    if (!this.world.module(module)) return { reason: 'changed' };
    return text === '' || isValidDescription(text) ? undefined : { reason: 'invalid_text' };
  }

  /** Cells of instances follow their module; only their levers and buttons can be used. */
  private checkCell(command: CellCommand): Refusal | undefined {
    const { x, y } = command;
    if (!isInWorld(x, y)) return { reason: 'outside' };
    if (command.kind === 'label') {
      // The label in a source's top left cell is the module's name: always there, and its own.
      const source = sourceAt(this.world, x, y);
      if (source?.x === x && source.y === y) {
        if (command.text === '') return { reason: 'name_required', module: source.id };
        const taken = moduleNamed(this.world, command.text, source.id);
        if (taken !== undefined) return { reason: 'name_taken', module: taken };
      }
    }
    const instance = instanceAt(this.world, x, y);
    if (!instance) return undefined;
    if (command.kind === 'interact') {
      const block = this.world.get(x, y);
      const next = block && interactWith(block);
      if (!block || !next || sameStructure(block, next)) return undefined;
    }
    return { reason: 'locked', module: instance.module };
  }

  private executeCell(command: CellCommand): boolean {
    const { x, y } = command;
    const current = this.world.get(x, y);
    switch (command.kind) {
      case 'place':
        if (current || !isPlaceable(command.block)) return false;
        this.edit(x, y, command.block);
        this.forgetMoves([cellKey(x, y)]);
        this.propagate([[x, y]], [], false);
        return true;
      case 'remove': {
        if (!current) return false;
        // The two halves of an extended piston are removed together.
        const partner = pistonPartner(this.world, x, y);
        this.edit(x, y, undefined);
        if (partner) this.edit(...partner, undefined);
        this.forgetMoves(partner ? [cellKey(x, y), cellKey(...partner)] : [cellKey(x, y)]);
        this.propagate(partner ? [[x, y], partner] : [[x, y]], [], isPistonPart(current));
        return true;
      }
      case 'interact': {
        const next = current && interactWith(current);
        if (!next) return false;
        this.edit(x, y, next);
        this.forgetMoves([cellKey(x, y)]);
        // Only a change of structure (a delayer's delay) reaches the copies; a lever stays its own.
        if (!sameStructure(current, next)) this.propagate([[x, y]], [], false);
        return true;
      }
      case 'label': {
        const text = command.text === '' ? undefined : command.text;
        if (text !== undefined && !isValidLabel(text)) return false;
        if (this.world.label(x, y) === text) return false;
        this.world.setLabel(x, y, text);
        this.propagate([], [[x, y]], false);
        return true;
      }
    }
  }

  private patchFor(command: AreaCommand): Patch | Refusal {
    switch (command.kind) {
      case 'paste':
        return pastePatch(this.world, command.x, command.y, command.fragment);
      case 'removeArea':
        return removePatch(this.world, command.area);
      case 'dissolveModule':
        return dissolveModulePatch(this.world, command.module);
      case 'moveArea':
        return movePatch(this.world, command.area, command.toX, command.toY, command.rotation);
      case 'makeModule':
        return makeModulePatch(this.world, command.area, command.name);
      case 'patch':
        return withCurrentInstances(this.world, command.patch);
    }
  }

  /** Applies a checked patch, then brings every copy of a changed source in step. */
  private applyPatch({ remove, add }: Patch): void {
    const cells: (readonly [number, number])[] = [];
    const labels: (readonly [number, number])[] = [];
    const writer = this.writer(cells, labels);
    for (const [x, y] of remove.blocks) {
      if (!this.world.get(x, y)) continue;
      const partner = pistonPartner(this.world, x, y);
      writer.setBlock(x, y, undefined);
      if (partner) writer.setBlock(...partner, undefined);
    }
    for (const [x, y] of remove.labels) writer.setLabel(x, y, undefined);
    // Copies of a removed instance nested in other copies show its name in their own top left
    // cell, which no cell of the outer source turns to, so syncing would leave it behind.
    const nestedNames = remove.instances.flatMap(({ id }) =>
      placementsThrough(this.world, id).filter(({ path }) => path[0] !== id),
    );
    for (const { x, y, reserved } of nestedNames) {
      const outerName = reserved.some(([rx, ry]) => rx === x && ry === y);
      if (!outerName && this.world.label(x, y) !== undefined) writer.setLabel(x, y, undefined);
    }
    for (const { id } of remove.instances) this.world.removeInstance(id);
    for (const { id } of remove.modules) this.world.removeModule(id);
    for (const source of add.modules) this.world.setModule(source);
    for (const instance of add.instances) this.world.setInstance(instance);
    for (const [x, y, block] of add.blocks) writer.setBlock(x, y, block);
    for (const [x, y, text] of add.labels) writer.setLabel(x, y, text);
    // A pasted instance may have been copied before its module changed, so it follows the
    // source, and so do the copies nested in it, whose labels are theirs to show.
    for (const { id } of add.instances) {
      for (const placement of placementsThrough(this.world, id)) {
        syncPlacement(this.world, placement, writer);
      }
    }
    // Following the source can take the head of a piston that was extended in the copy.
    this.mendPistons(cells);
    this.forgetMoves(cells.map(([x, y]) => cellKey(x, y)));
    this.propagate(
      cells,
      labels,
      remove.blocks.some(([, , block]) => isPistonPart(block)),
    );
  }

  /**
   * The patch as it turned out: pasted instances follow their module, so their blocks are the
   * ones now in the world, which undoing the patch must remove.
   */
  private settled(patch: Patch): Patch {
    if (patch.add.instances.length === 0) return patch;
    const rects = patch.add.instances.flatMap(
      (instance) => instanceRect(this.world, instance) ?? [],
    );
    const inInstance = (x: number, y: number): boolean =>
      rects.some((rect) => rectContains(rect, x, y));
    const blocks: PlacedBlock[] = patch.add.blocks.filter(([x, y]) => !inInstance(x, y));
    for (const rect of rects) {
      this.world.forEachInRect(
        rect.x,
        rect.y,
        rect.x + rect.width - 1,
        rect.y + rect.height - 1,
        (x, y, block) => blocks.push([x, y, block]),
      );
    }
    const labels: PlacedLabel[] = patch.add.labels.filter(([x, y]) => !inInstance(x, y));
    this.world.forEachLabel((x, y, text) => {
      if (inInstance(x, y)) labels.push([x, y, text]);
    });
    return { ...patch, add: { ...patch.add, blocks, labels } };
  }

  /**
   * Makes every copy of a module follow the changed cells and labels of its source. Cells of
   * an instance nested in a source are reached too: their module's placements include the
   * copies nested in instances of the outer module.
   */
  private propagate(
    cells: readonly (readonly [number, number])[],
    labels: readonly (readonly [number, number])[],
    removedPiston: boolean,
  ): void {
    if (this.world.moduleVersion === 0) return;
    const changes = new Map<number, SourceChange>();
    const changeOf = (x: number, y: number): SourceChange | undefined => {
      const source = sourceAt(this.world, x, y);
      if (!source) return undefined;
      const change = changes.get(source.id) ?? { source, cells: [], labels: [] };
      changes.set(source.id, change);
      return change;
    };
    for (const [x, y] of cells) changeOf(x, y)?.cells.push([x, y]);
    for (const [x, y] of labels) changeOf(x, y)?.labels.push([x, y]);

    const touched: (readonly [number, number])[] = [];
    const writer = this.writer(touched, []);
    for (const { source, cells: changed, labels: relabelled } of changes.values()) {
      // Pistons move blocks in each copy on their own, so a copy may no longer match its
      // source beyond the changed cells; it is then rebuilt whole, keeping its state wherever
      // the structure still matches. Pistons never move labels, so a change of labels alone
      // needs no rebuild.
      const rebuild = changed.length > 0 && (removedPiston || holdsPiston(this.world, source));
      for (const placement of placementsOf(this.world, source.id)) {
        if (rebuild) {
          syncPlacement(this.world, placement, writer);
          continue;
        }
        for (const [x, y] of changed) {
          syncCell(this.world, placement, x - source.x, y - source.y, writer);
        }
        for (const [x, y] of relabelled) {
          syncLabel(this.world, placement, x - source.x, y - source.y, writer);
        }
      }
    }
    this.mendPistons(touched);
    this.forgetMoves(touched.map(([x, y]) => cellKey(x, y)));
  }

  /**
   * A copy's piston may be extended where the source's is not, so following the source can
   * leave half a piston behind: a head alone is removed, a piston without its head retracts.
   */
  private mendPistons(cells: readonly (readonly [number, number])[]): void {
    for (const [cx, cy] of cells) {
      for (const [x, y] of [
        [cx, cy],
        ...DIRECTIONS.map((side) => {
          const [dx, dy] = offset(side);
          return [cx + dx, cy + dy] as const;
        }),
      ] as const) {
        const block = this.world.get(x, y);
        if (block?.type !== 'piston_head' && !(block?.type === 'piston' && block.extended))
          continue;
        const partner = pistonPartner(this.world, x, y);
        const other = partner && this.world.get(...partner);
        const whole =
          block.type === 'piston'
            ? other?.type === 'piston_head' && other.facing === block.facing
            : other?.type === 'piston' && other.extended && other.facing === block.facing;
        if (whole) continue;
        this.edit(x, y, block.type === 'piston' ? { ...block, extended: false } : undefined);
      }
    }
  }

  /** Writes through the simulation, noting every cell and label it changes. */
  private writer(
    cells: (readonly [number, number])[],
    labels: (readonly [number, number])[],
  ): CellWriter {
    return {
      setBlock: (x, y, block) => {
        this.edit(x, y, block);
        cells.push([x, y]);
      },
      setLabel: (x, y, text) => {
        this.world.setLabel(x, y, text);
        labels.push([x, y]);
      },
    };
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

/** The changed cells and labels of one module's source, during one command. */
interface SourceChange {
  readonly source: ModuleArea;
  readonly cells: (readonly [number, number])[];
  readonly labels: (readonly [number, number])[];
}

function isPistonPart(block: Block): boolean {
  return block.type === 'piston' || block.type === 'piston_head';
}

function isEmptyPatch({ remove, add }: Patch): boolean {
  return [remove, add].every(
    (content) =>
      content.blocks.length +
        content.labels.length +
        content.instances.length +
        content.modules.length ===
      0,
  );
}

/** Drops every plan that claims a cell another plan also claims. */
function withoutConflicts(plans: readonly PistonPlan[]): PistonPlan[] {
  const claimCount = new Map<number, number>();
  for (const plan of plans) {
    for (const cell of plan.claims) claimCount.set(cell, (claimCount.get(cell) ?? 0) + 1);
  }
  return plans.filter((plan) => plan.claims.every((cell) => claimCount.get(cell) === 1));
}
