import { flattenFragment, type Fragment, type ReadonlyWorld } from '@ruda/core';

/**
 * The copied area, kept while the game is open, so it can be pasted into another world too.
 * Instances name modules by number, and a number means a module only within the world as it
 * is open now: once a world is closed, its numbers may be given out again when it is opened
 * next. So the clipboard remembers the open world itself, and anywhere else (another world, or
 * the same one opened again) instances become plain blocks. Bringing modules along comes later,
 * with the library.
 */
let copied: { readonly fragment: Fragment; readonly world: ReadonlyWorld } | undefined;

export function copyToClipboard(fragment: Fragment, world: ReadonlyWorld): void {
  copied = { fragment, world };
}

/** What to paste into the world, if anything was copied. */
export function clipboardFor(world: ReadonlyWorld): Fragment | undefined {
  if (!copied) return undefined;
  return copied.world === world ? copied.fragment : flattenFragment(copied.fragment);
}
