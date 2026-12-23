import { readonly, ref } from 'vue';

/** The page as browsers have it: Safari (iPad) offers the full screen only under its prefix. */
interface FullscreenPage {
  readonly fullscreenEnabled?: boolean;
  readonly webkitFullscreenEnabled?: boolean;
  readonly fullscreenElement?: Element | null;
  readonly webkitFullscreenElement?: Element | null;
  readonly exitFullscreen?: () => Promise<void>;
  readonly webkitExitFullscreen?: () => unknown;
}

interface FullscreenElement {
  readonly requestFullscreen?: (options?: FullscreenOptions) => Promise<void>;
  readonly webkitRequestFullscreen?: () => unknown;
}

const page = document as FullscreenPage;

/**
 * Whether the browser can show the page on the whole screen. Safari on the iPhone cannot; there
 * only Ruda added to the Home Screen opens without the browser's bars.
 */
export const fullscreenAvailable = Boolean(page.fullscreenEnabled || page.webkitFullscreenEnabled);

/** Opened from the home screen as an app: there are no browser bars to hide. */
export const installed =
  window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches ||
  (navigator as Navigator & { readonly standalone?: boolean }).standalone === true;

function isFullscreen(): boolean {
  return Boolean(page.fullscreenElement ?? page.webkitFullscreenElement);
}

const active = ref(isFullscreen());
for (const event of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(event, () => (active.value = isFullscreen()));
}

/** Whether the page is on the whole screen now; the player may leave it with the system's back. */
export const fullscreen = readonly(active);

/** A refusal (no tap just before, or the browser says no) leaves the page as it is. */
function settle(request: unknown): void {
  void Promise.resolve(request).catch(() => undefined);
}

/** Puts the page on the whole screen; it must follow a tap closely, or the browser refuses. */
export function enterFullscreen(): void {
  if (!fullscreenAvailable || isFullscreen()) return;
  const root = document.documentElement as FullscreenElement;
  settle(
    root.requestFullscreen
      ? root.requestFullscreen({ navigationUI: 'hide' })
      : root.webkitRequestFullscreen?.(),
  );
}

export function exitFullscreen(): void {
  if (!isFullscreen()) return;
  settle(page.exitFullscreen ? page.exitFullscreen() : page.webkitExitFullscreen?.());
}
