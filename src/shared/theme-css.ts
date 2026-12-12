import type { ExternalPalette } from './palette';
import { DEFAULT_THEME, buildThemeVars, themeSelectors, themeToCss, type ThemeConfig } from './theme-model';

/** Set on <html> by the page while Deezer's full-screen lyrics view is open (see lyrics-calm.ts). */
export const LYRICS_OPEN_CLASS = 'breezr-lyrics-open';

// Deezer paints its lyrics view with its own light/dark variables (a `data-theme` div of its own, which the
// normal theme leaves alone on purpose) and a background class of its own. In cover mode that area takes the
// cover's colours too, so the lyrics, their background and the player bar match.
const LYRICS_AREA = '.player-lyrics-full [data-theme]';
const LYRICS_BACKGROUND = `.player-lyrics-full > [data-theme] {
  background-color: var(--tempo-colors-background-neutral-primary-default) !important;
}
`;

/** Length of the cross-fade between two looks in cover mode (see theme-fade.ts). */
const FADE_CSS = `::view-transition-group(root) {
  animation-duration: 0.4s;
}
`;

/** Everything the page needs for a theme: the source's colours, and the cover's on top while a track has one. */
export function pageCss(input: { theme: ThemeConfig; palette: ExternalPalette | null; cover: ExternalPalette | null }): string {
  const { theme, palette, cover } = input;
  const base = theme.enabled ? themeToCss(buildThemeVars(theme, palette)) : '';
  if (!theme.cover.enabled) return base;
  if (!cover) return FADE_CSS + base;
  // Cover mode works with the custom theme off too: it then starts from Breezr's default look.
  const look = theme.enabled ? theme : DEFAULT_THEME;
  // A grey cover gives no accent: the source's accent stays (not the manual colour hidden behind the source).
  const source = theme.enabled ? palette : null;
  const layer = cover.colors.accent || !source?.colors.accent ? cover : {
    ...cover,
    colors: { ...cover.colors, accent: source.colors.accent },
    ...(source.onAccent ? { onAccent: source.onAccent } : {}),
  };
  const vars = buildThemeVars(look, layer);
  const lyrics = themeToCss(vars, LYRICS_AREA) + LYRICS_BACKGROUND;
  if (theme.cover.scope === 'lyrics') {
    // Tells the page script to cross-fade when the view opens or closes (the colours change then).
    const flag = ':root {\n  --breezr-fade-lyrics: 1;\n}\n';
    return FADE_CSS + flag + base + themeToCss(vars, themeSelectors(LYRICS_OPEN_CLASS)) + lyrics;
  }
  return FADE_CSS + themeToCss(vars) + lyrics;
}
