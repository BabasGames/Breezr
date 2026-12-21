const TOAST_STYLE = [
  'position:fixed', 'inset-block-start:84px', 'inset-inline-end:24px', 'z-index:2147483646', 'max-inline-size:320px',
  'padding:10px 14px', 'border-radius:10px', 'font:600 13px/1.4 Inter, system-ui, sans-serif',
  'background:var(--tempo-colors-background-neutral-tertiary-default, #29282d)',
  'color:var(--tempo-colors-text-neutral-primary-default, #fdfcfe)', 'box-shadow:0 8px 24px rgb(0 0 0 / 0.35)',
].join(';');

/** A short message at the top right, gone after 3 s. */
export function toast(text: string) {
  document.querySelector('.breezr-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'breezr-toast';
  el.setAttribute('role', 'status');
  el.style.cssText = TOAST_STYLE;
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 3000);
}
