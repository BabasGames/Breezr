import type { ExternalPalette } from './palette';
import { DEFAULT_THEME, buildThemeVars, themeToCss, type ThemeConfig } from './theme-model';

/** Set on <html> by the page while Deezer's full-screen lyrics view is open (see lyrics-calm.ts). */
export const LYRICS_OPEN_CLASS = 'breezr-lyrics-open';
/** Deezer's player bar: all that shows of the page while the lyrics view is open. */
export const PLAYER_BAR = '[data-testid="miniplayer_container"]';

// Deezer paints its lyrics view with its own light/dark variables (a `data-theme` div of its own, which the
// normal theme leaves alone on purpose) and a background class of its own. In cover mode that area takes the
// cover's colours too, so the lyrics, their background and the player bar match.
// Ranked above the source's rule for nested dark (or light) parts, which matches this view whenever Deezer gives it
// the page's own look.
const LYRICS_VIEW = ':root .player-lyrics-full.player-lyrics-full';
const LYRICS_AREA = `${LYRICS_VIEW}, ${LYRICS_VIEW} [data-theme]`;
// Wins over Deezer's single class by its specificity: !important would also win over the colour fade's animation.
const LYRICS_BACKGROUND = `.player-lyrics-full.player-lyrics-full > [data-theme] {
  background-color: var(--tempo-colors-background-neutral-primary-default);
  color: var(--tempo-colors-text-neutral-primary-default);
}
`;

/** Everything the page needs for a theme: the source's colours, and the cover's on top while a track has one. */
export function pageCss(input: { theme: ThemeConfig; palette: ExternalPalette | null; cover: ExternalPalette | null }): string {
  const { theme, palette, cover } = input;
  const base = theme.enabled ? themeToCss(buildThemeVars(theme, palette)) : '';
  if (!theme.cover.enabled || !cover) return base;
  // Cover mode works with the custom theme off too: it then starts from Breezr's default look.
  const look = theme.enabled ? theme : DEFAULT_THEME;
  const vars = buildThemeVars(look, cover);
  const lyrics = themeToCss(vars, LYRICS_AREA) + LYRICS_BACKGROUND;
  if (theme.cover.scope === 'lyrics') {
    // Tells the page script to fade when the view opens or closes (the colours change then).
    const flag = ':root {\n  --breezr-fade-lyrics: 1;\n}\n';
    // Only the player bar changes with it. The page is hidden behind the view, and recolouring all of it froze
    // Deezer for 0.3 s: the view's closing slide was skipped.
    const bar = `:root.${LYRICS_OPEN_CLASS} ${PLAYER_BAR}`;
    const inherited = `${bar} {\n  color: var(--tempo-colors-text-neutral-primary-default);\n}\n`;
    return flag + base + themeToCss(vars, bar) + inherited + lyrics;
  }
  return themeToCss(vars) + lyrics;
}
