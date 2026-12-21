// Right against the window's edge, so only its left corners are round.
const TOAST_STYLE = [
  'position:absolute', 'right:0', 'z-index:4', 'max-inline-size:320px', 'box-sizing:border-box',
  'padding:14px 20px', 'border-radius:16px 0 0 16px', 'font:600 14px/1.4 Inter, system-ui, sans-serif',
  'background:var(--tempo-colors-background-neutral-tertiary-default, #29282d)',
  'color:var(--tempo-colors-text-neutral-primary-default, #fdfcfe)', 'box-shadow:0 8px 24px rgb(0 0 0 / 0.35)',
].join(';');
const SHOWN_MS = 3000;
// Level with the buttons under the lyrics, or above them when the window is too narrow for both.
const BOTTOM = '56px';
const BOTTOM_NARROW = '120px';
const NARROW_PX = 1100;

/**
 * A short message at the bottom right of the lyrics view, gone after 3 s. Inside the view, because that is where the
 * cover's colours apply: the rest of the page may keep the user's own.
 */
export function toast(text: string) {
  document.querySelector('.breezr-toast')?.remove();
  const view = document.querySelector('.player-lyrics-full');
  if (!view) return;
  const el = document.createElement('div');
  el.className = 'breezr-toast';
  el.setAttribute('role', 'status');
  el.style.cssText = TOAST_STYLE;
  el.style.bottom = innerWidth < NARROW_PX ? BOTTOM_NARROW : BOTTOM;
  el.textContent = text;
  view.append(el);
  // Slides in from the edge and back out; opacity alone for those who asked their system for less motion.
  const away = matchMedia('(prefers-reduced-motion: reduce)').matches ? { opacity: 0 } : { translate: '100%', opacity: 0 };
  el.animate([away, {}], { duration: 250, easing: 'ease-out' });
  setTimeout(() => {
    el.animate([{}, away], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  }, SHOWN_MS);
}
