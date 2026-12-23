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

/**
 * The commands on a selection, in the order of the action bar; Delete comes last, away from the
 * others. Place puts down what is in hand where its ghost waits, which only touch controls do
 * with a button; the mouse places with a click.
 */
export const AREA_COMMANDS = [
  'copy',
  'cut',
  'paste',
  'rotate',
  'module',
  'delete',
  'place',
] as const;
export type AreaCommandName = (typeof AREA_COMMANDS)[number];

/** UI state of the hotbar; shared by the Vue panel and the canvas input handlers. */
export interface HotbarState {
  selected: number;
  facing: Direction;
  /** Whether an area is selected; the action bar then takes the hotbar's place. */
  selecting: boolean;
  /** Which commands can be used right now; the others are greyed out. */
  available: Record<AreaCommandName, boolean>;
  /**
   * What is in hand, waiting for a click to place it: a paste (placed once) or a module (placed
   * again with every click).
   */
  holding: 'paste' | 'module' | undefined;
  /** The select cursor (Q, or the hotbar's Select slot): the next press starts a selection. */
  selectArmed: boolean;
  /** The label tool (touch screens): the next tap writes a label. */
  labelArmed: boolean;
}

export function createHotbarState(): HotbarState {
  return {
    selected: 0,
    facing: Direction.North,
    selecting: false,
    available: {
      copy: false,
      cut: false,
      paste: false,
      rotate: false,
      module: false,
      delete: false,
      place: false,
    },
    holding: undefined,
    selectArmed: false,
    labelArmed: false,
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

/** While an area is selected or something is in hand, the action bar takes the hotbar's place. */
export function actionBarShown(state: HotbarState): boolean {
  return state.selecting || state.holding !== undefined;
}
