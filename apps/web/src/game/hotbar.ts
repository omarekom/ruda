import {
  BUTTON_TICKS,
  createBlock,
  Direction,
  isRotatable,
  rotateClockwise,
  type Block,
  type BlockType,
} from '@ruda/core';

/** In the order a signal flows through a circuit: inputs, wiring, logic, outputs, building. */
export const HOTBAR_SLOTS: readonly BlockType[] = [
  'lever',
  'button',
  'power_block',
  'wire',
  'crossing',
  'torch',
  'delayer',
  'lamp',
  'piston',
  'stone',
];

/** The number key that selects a slot: 1–9, then 0 for the tenth. */
export function slotKey(index: number): string {
  return String((index + 1) % 10);
}

export function slotForKey(digit: number): number {
  return digit === 0 ? 9 : digit - 1;
}

/** Where the hotbar lies over the canvas, in CSS pixels: its left and right edges and its top. */
export interface HotbarSpan {
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

/** Building places blocks; selecting works on areas, and the hotbar holds commands instead. */
export type EditMode = 'build' | 'select';

/** The commands of selection mode, in hotbar order; Delete comes last, away from the others. */
export const AREA_COMMANDS = ['copy', 'cut', 'paste', 'rotate', 'module', 'delete'] as const;
export type AreaCommandName = (typeof AREA_COMMANDS)[number];

/** UI state of the hotbar; shared by the Vue panel and the canvas input handlers. */
export interface HotbarState {
  selected: number;
  facing: Direction;
  mode: EditMode;
  /** Which commands can be used right now; the others are greyed out. */
  available: Record<AreaCommandName, boolean>;
  /** The latest command run, to pop up its name; `at` tells repeats apart. */
  ran: { readonly command: AreaCommandName; readonly at: number } | undefined;
  /**
   * What is in hand, waiting for a click to place it: a paste (placed once) or a module (placed
   * again with every click, in either mode).
   */
  holding: 'paste' | 'module' | undefined;
}

export function createHotbarState(): HotbarState {
  return {
    selected: 0,
    facing: Direction.North,
    mode: 'build',
    available: {
      copy: false,
      cut: false,
      paste: false,
      rotate: false,
      module: false,
      delete: false,
    },
    ran: undefined,
    holding: undefined,
  };
}

export function selectedType(state: HotbarState): BlockType {
  return HOTBAR_SLOTS[state.selected] ?? 'stone';
}

export function heldBlock(state: HotbarState): Block {
  return createBlock(selectedType(state), state.facing);
}

/**
 * How a slot's block is shown in the hotbar: switched on, so its red stands out on the dark
 * slot. Pistons stay retracted, as an extended one would need its head beside it.
 */
export function hotbarIcon(type: BlockType, facing: Direction): Block {
  const block = createBlock(type, facing);
  switch (block.type) {
    case 'lever':
      return { ...block, on: true };
    case 'torch':
      return { ...block, lit: true };
    case 'button':
      return { ...block, remaining: BUTTON_TICKS };
    case 'delayer':
      return { ...block, line: block.line.map(() => true) };
    default:
      return block;
  }
}

export function selectSlot(state: HotbarState, index: number): void {
  if (index >= 0 && index < HOTBAR_SLOTS.length) state.selected = index;
}

export function rotateHeld(state: HotbarState): void {
  if (isRotatable(selectedType(state))) state.facing = rotateClockwise(state.facing);
}
