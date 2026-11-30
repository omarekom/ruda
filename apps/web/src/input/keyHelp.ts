import { computed, onBeforeUnmount, ref, shallowReactive } from 'vue';

/**
 * One line of the `?` overlay: an action (an i18n key under keyHelp.actions) and its keys.
 * Keys written as lowercase words are named through i18n (see `keyLabel`).
 */
export type KeyRow = readonly [action: string, ...keys: string[]];

/** A group of rows under a heading (an i18n key under keyHelp.sections). */
export interface KeySection {
  readonly section: string;
  readonly rows: readonly KeyRow[];
}

/** What a screen lists: plain rows, or rows sorted into sections when there are many. */
export type KeyHelpContent = readonly KeyRow[] | readonly KeySection[];

interface Screen {
  readonly rows: () => KeyHelpContent;
}

const screens = shallowReactive<Screen[]>([]);
const blockers = ref(0);

/**
 * Lists the keys that work on a screen for the `?` overlay, while the calling component is
 * mounted. Called during setup, so a screen opened later is listed on top of earlier ones.
 */
export function useKeyHelp(rows: () => KeyHelpContent): void {
  const screen: Screen = { rows };
  screens.push(screen);
  onBeforeUnmount(() => screens.splice(screens.indexOf(screen), 1));
}

/** Turns the `?` overlay off while the calling component (a dialog, a notice) is mounted. */
export function useKeyHelpBlocker(): void {
  blockers.value++;
  onBeforeUnmount(() => blockers.value--);
}

/**
 * The keys of the screen in front, in sections (plain rows make one without a heading); empty
 * when there is nothing to show.
 */
export const keyHelpSections = computed<readonly KeySection[]>(() => {
  const content = blockers.value > 0 ? [] : (screens.at(-1)?.rows() ?? []);
  if (content.length === 0) return [];
  return isSectioned(content) ? content : [{ section: '', rows: content }];
});

function isSectioned(content: KeyHelpContent): content is readonly KeySection[] {
  return content.some((item) => 'section' in item);
}

/** Keys written as words (mouse buttons, arrows) are translated; letters and symbols are shown as is. */
export function keyLabel(t: (key: string) => string, key: string): string {
  return /^[a-z]/.test(key) ? t(`game.controls.keys.${key}`) : key;
}
