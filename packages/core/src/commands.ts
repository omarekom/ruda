import type { Block } from './blocks';
import type { Rect, Rotation } from './coords';
import type { Fragment, Patch } from './areas';

/**
 * A serializable world edit. Every change to the world goes through a command so that
 * edits can later be undone, replayed or sent over the network.
 */
export type Command = CellCommand | AreaCommand | DescribeCommand;

/** An edit of a single cell. Inside a module's source it also changes every copy. */
export type CellCommand =
  | { readonly kind: 'place'; readonly x: number; readonly y: number; readonly block: Block }
  | { readonly kind: 'remove'; readonly x: number; readonly y: number }
  /** Interacts with the block: flips a lever, presses a button, cycles a delayer's delay. */
  | { readonly kind: 'interact'; readonly x: number; readonly y: number }
  /** Sets the text of the label starting in the cell; an empty text removes the label. */
  | { readonly kind: 'label'; readonly x: number; readonly y: number; readonly text: string };

/** An edit of a whole area, done as one step. */
export type AreaCommand =
  /** Places a copied area with its top left corner in the cell; every cell it fills must be free. */
  | { readonly kind: 'paste'; readonly x: number; readonly y: number; readonly fragment: Fragment }
  /** Removes everything in the area: blocks, labels, instances, and modules whose source it covers. */
  | { readonly kind: 'removeArea'; readonly area: Rect }
  /** Moves everything in the area so its top left corner lands in (toX, toY), turned clockwise. */
  | {
      readonly kind: 'moveArea';
      readonly area: Rect;
      readonly toX: number;
      readonly toY: number;
      readonly rotation: Rotation;
    }
  /** Makes the area the source of a new module, with its name in the top left cell. */
  | { readonly kind: 'makeModule'; readonly area: Rect; readonly name: string }
  /** Dissolves a module that is not used; the blocks and labels of its source stay as they are. */
  | { readonly kind: 'dissolveModule'; readonly module: number }
  /** Removes and adds exact content; what the other area commands come down to, and their undo. */
  | { readonly kind: 'patch'; readonly patch: Patch };

/**
 * Sets a module's description; an empty text removes it. Typed in the modules panel, whose
 * text field has its own undo, so the world's history leaves it out.
 */
export interface DescribeCommand {
  readonly kind: 'describeModule';
  readonly module: number;
  readonly text: string;
}

const CELL_KINDS: ReadonlySet<Command['kind']> = new Set(['place', 'remove', 'interact', 'label']);

export function isCellCommand(command: Command): command is CellCommand {
  return CELL_KINDS.has(command.kind);
}
