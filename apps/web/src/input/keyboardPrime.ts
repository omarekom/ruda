let proxy: HTMLInputElement | undefined;

/**
 * Brings up the on-screen keyboard for a text field about to be shown. Phones (iOS above all)
 * show it only for a field focused right inside the tap's own handler, but Vue shows the field
 * a moment later. So an invisible stand-in takes the focus now, and the keyboard stays up when
 * the real field takes the focus from it.
 */
export function primeKeyboard(): void {
  if (!proxy) {
    proxy = document.createElement('input');
    proxy.setAttribute('aria-hidden', 'true');
    proxy.tabIndex = -1;
    // At least 16 px, or iOS zooms the page in to it; in the upper part of the view, where
    // the label being typed is brought, so the page does not scroll to it.
    Object.assign(proxy.style, {
      position: 'fixed',
      top: '20%',
      left: '0',
      width: '1px',
      height: '1px',
      opacity: '0',
      fontSize: '16px',
      pointerEvents: 'none',
    });
    document.body.append(proxy);
  }
  proxy.focus({ preventScroll: true });
}
