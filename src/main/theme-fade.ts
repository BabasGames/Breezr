// Cover mode changes the whole page's colours on every track. Animating the colour variables made Chromium
// recalculate all of Deezer's styles on every frame (measured: 4-5 frames of ~170 ms per change), so the page
// cross-fades instead: Chromium captures the old look, the new style sheet goes in, and it fades between the
// two pictures on the compositor (View Transitions). The page is frozen for that moment only.

/**
 * In the page: start a view transition and answer true once the old look is captured, or false when there is no
 * fade (no API, reduced motion, hidden window, another transition). The update waits for FADE_END, 1 s at most.
 */
const FADE_START = `new Promise((resolve) => {
  if (!document.startViewTransition || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return resolve(false);
  const transition = document.startViewTransition(() => new Promise((done) => {
    window.__breezrFadeDone = done;
    setTimeout(done, 1000);
    resolve(true);
  }));
  transition.ready.catch(() => resolve(false));
  transition.finished.catch(() => undefined);
})`;
const FADE_END = 'window.__breezrFadeDone?.(); window.__breezrFadeDone = undefined;';

/** Runs `swap` (the style sheet change) between the capture of the old look and the fade to the new one. */
export async function swapWithFade(run: (js: string) => Promise<unknown>, swap: () => Promise<void>): Promise<void> {
  const started = await run(FADE_START).then((v) => v === true, () => false);
  try {
    await swap();
  } finally {
    if (started) await run(FADE_END).catch(() => undefined);
  }
}
