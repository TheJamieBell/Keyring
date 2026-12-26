/**
 * Smooth scrolling for in-page links, without smoothing the first jump to a #fragment.
 * The stylesheets only glide when <html> has the class "ready" (and the visitor hasn't asked for
 * reduced motion). Browsers may scroll to the address's #fragment just after the load event, so
 * the class waits until after load and the visitor's first tap, click or key press.
 */
export function smoothScrollAfterLoad(): void {
  const root = document.documentElement;
  const arm = () => {
    const ready = () => root.classList.add('ready');
    for (const type of ['pointerdown', 'keydown', 'touchstart'] as const) window.addEventListener(type, ready, { once: true, passive: true, capture: true });
  };
  if (document.readyState === 'complete') arm();
  else window.addEventListener('load', arm, { once: true });
}
