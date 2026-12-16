// The page does the fading (see colour-fade.ts in the page bundle): it holds the colours on screen while the style
// sheet is replaced from here, then lets them fade to the new ones.

/** Runs `swap` (the style sheet change) while the page holds its old colours, then lets them fade. */
export async function swapWithFade(
  run: (js: string) => Promise<unknown>, swap: () => Promise<void>, opts: { lyricsOnly?: boolean } = {},
): Promise<void> {
  // False when the page has no fade to do (or no bundle yet): the colours then change at once.
  const started = await run(`window.__breezrFade?.hold("${opts.lyricsOnly ? 'lyrics' : 'page'}") ?? false`).then((v) => v === true, () => false);
  try {
    await swap();
  } finally {
    if (started) await run('window.__breezrFade?.play()').catch(() => undefined);
  }
}
