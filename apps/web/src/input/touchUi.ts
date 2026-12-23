import { readonly, ref, type Ref } from 'vue';

function mediaQuery(query: string): Readonly<Ref<boolean>> {
  const list = window.matchMedia(query);
  const matches = ref(list.matches);
  list.addEventListener('change', (event) => (matches.value = event.matches));
  return readonly(matches);
}

/**
 * Whether a finger is the main way of pointing (phones, tablets). The interface then shows
 * buttons for what the keyboard does elsewhere and leaves out key hints. Fingers work on the
 * world on any device; this only decides what the interface shows.
 */
export const touchUi = mediaQuery('(pointer: coarse)');

/**
 * A touch screen with little room (a phone either way up): the hotbar becomes a drawer that can
 * be slid out of the way, and the corner's buttons a strip that folds away.
 */
export const phoneUi = mediaQuery(
  '(pointer: coarse) and (max-width: 599px), (pointer: coarse) and (max-height: 499px)',
);

/**
 * A phone on its side: the screen is wide but low, so the hotbar is a drawer along the left
 * edge and the corner's buttons a strip along the right one.
 */
export const sideUi = mediaQuery(
  '(pointer: coarse) and (max-height: 499px) and (orientation: landscape)',
);
