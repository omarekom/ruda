import { computed, shallowRef } from 'vue';
import { installed } from './fullscreen';
import { touchUi } from './input/touchUi';

/** Chrome's and Edge's offer to install the page as an app; not in the DOM types yet. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
}

/** An iPhone or iPad; an iPad's Safari says it is a Mac, but no Mac has a touch screen. */
const apple =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const offer = shallowRef<InstallPromptEvent>();

/**
 * How Ruda can be put on this device's home screen: through the browser's own prompt, by the
 * steps Apple's devices need (Share, then Add to Home Screen), or not at all here: already
 * opened from the home screen, no way the page can offer, or a computer, where an app on the
 * desktop is worth little.
 */
export const installWay = computed<'prompt' | 'homeScreen' | undefined>(() => {
  if (installed) return undefined;
  if (apple) return 'homeScreen';
  return offer.value && touchUi.value ? 'prompt' : undefined;
});

/**
 * Keeps the browser's install offer for the Install button instead of letting the browser show
 * its own bar. The offer comes right after the page loads, so this runs before the app mounts.
 */
export function listenForInstallOffer(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer.value = event as InstallPromptEvent;
  });
  window.addEventListener('appinstalled', () => (offer.value = undefined));
}

/** Opens the browser's install prompt. An offer can be used once; the browser may make another. */
export function promptInstall(): void {
  const event = offer.value;
  offer.value = undefined;
  void event?.prompt().catch(() => undefined);
}

/**
 * Asks the browser to keep the worlds even when it runs short of space or the site is not
 * visited for a while. Chrome and Safari decide by themselves; Firefox asks the player, so this
 * is called right after they saved a world, when the question makes sense.
 */
export function keepWorldsStored(): void {
  const storage = navigator.storage as StorageManager | undefined;
  if (!storage?.persist) return;
  void storage
    .persisted()
    .then((persisted) => (persisted ? true : storage.persist()))
    .catch(() => undefined);
}
