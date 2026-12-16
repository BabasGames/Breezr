import { describe, expect, test } from 'bun:test';
import { pageCss } from '../src/shared/theme-css';
import { coverPalette } from '../src/shared/cover-palette';
import { DEFAULT_THEME, buildThemeVars, themeToCss, type ThemeConfig } from '../src/shared/theme-model';

const BG = '--tempo-colors-background-neutral-primary-default';
const theme = (patch: Partial<ThemeConfig> = {}): ThemeConfig => ({ ...DEFAULT_THEME, enabled: true, ...patch });
const withCover = (scope: 'everywhere' | 'lyrics', patch: Partial<ThemeConfig> = {}) =>
  theme({ cover: { enabled: true, mode: 'cover', scope }, ...patch });
const red = coverPalette([200, 30, 30], 'cover');
/** The value a declaration block gives to `name`, for the block whose selector list contains `selector`. */
const valueIn = (css: string, selector: string, name: string) => {
  for (const block of css.split('}')) {
    const [sel, body] = block.split('{');
    if (!body || !sel.split(',').map((s) => s.trim()).includes(selector)) continue;
    const m = new RegExp(`${name}: ([^ ;]+)`).exec(body);
    if (m) return m[1];
  }
  return undefined;
};

describe('pageCss', () => {
  test('no cover = the CSS of today', () => {
    const t = theme({ colors: { accent: '#ff0000', background: '#101010', text: '#eeeeee' } });
    expect(pageCss({ theme: t, palette: null, cover: null })).toBe(themeToCss(buildThemeVars(t, null)));
    expect(pageCss({ theme: { ...t, enabled: false }, palette: null, cover: null })).toBe('');
  });

  test('everywhere: the cover background wins', () => {
    const css = pageCss({ theme: withCover('everywhere'), palette: null, cover: red });
    expect(valueIn(css, ':root:not([data-theme])', BG)).toBe(red.colors.background);
  });

  test('lyrics scope: only the player bar leaves the source, while the lyrics view is open', () => {
    const t = withCover('lyrics', { colors: { accent: '#ff0000', background: '#101010', text: '#eeeeee' } });
    const css = pageCss({ theme: t, palette: null, cover: red });
    expect(valueIn(css, ':root:not([data-theme])', BG)).toBe('#101010');
    expect(valueIn(css, ':root.breezr-lyrics-open [data-testid="miniplayer_container"]', BG)).toBe(red.colors.background);
    // Recolouring the whole page froze it for 0.3 s, right when the view starts to slide away.
    expect(css).not.toContain(':root.breezr-lyrics-open:not');
  });

  test('theme off + cover: CSS only while a cover is known', () => {
    const t = withCover('everywhere', { enabled: false });
    expect(pageCss({ theme: t, palette: null, cover: null })).not.toContain(`${BG}:`);
    expect(valueIn(pageCss({ theme: t, palette: null, cover: red }), ':root:not([data-theme])', BG)).toBe(red.colors.background);
  });

  test('no colour variable is animated: that recalculates the whole page on every frame', () => {
    const css = pageCss({ theme: withCover('everywhere'), palette: null, cover: red });
    expect(css).not.toContain('@property');
    expect(css).not.toContain('transition');
  });

  test('lyrics scope flags the page so opening the view cross-fades', () => {
    expect(pageCss({ theme: withCover('lyrics'), palette: null, cover: red })).toContain('--breezr-fade-lyrics: 1');
    expect(pageCss({ theme: withCover('everywhere'), palette: null, cover: red })).not.toContain('--breezr-fade-lyrics');
    expect(pageCss({ theme: withCover('lyrics'), palette: null, cover: null })).not.toContain('--breezr-fade-lyrics');
  });

  test('a grey cover\'s accent comes from the cover, not the source nor the manual colour', () => {
    const t = withCover('everywhere', { source: 'caelestia', colors: { accent: '#15e549', background: '#072207', text: '#fdfcfe' } });
    const source = { colors: { accent: '#00e5a0', background: '#190427', text: '#f5ddff' } };
    const grey = coverPalette([110, 100, 104], 'cover-dark', null);
    const css = pageCss({ theme: t, palette: source, cover: grey });
    expect(css).toContain(grey.colors.accent!);
    expect(css).not.toContain('#00e5a0');
    expect(css).not.toContain('#15e549');
  });

  test('on a dark cover too, the lyrics area takes the cover\'s colours over the source\'s', () => {
    // Deezer marks the view data-theme="dark", as the page: the source's rule for nested dark parts matches it.
    const css = pageCss({ theme: withCover('lyrics'), palette: null, cover: red });
    const rank = (selector: string) => (selector.match(/[.[]|:root/g) ?? []).length;
    const area = [...css.matchAll(/^(.*player-lyrics-full \[data-theme\].*) \{\n  --/gm)][0][1].split(', ').find((s) => s.endsWith('[data-theme]'))!;
    expect(rank(area)).toBeGreaterThan(rank(':root[data-theme="dark"] [data-theme="dark"]'));
  });

  test('cover mode forces the lyrics area colours', () => {
    const css = pageCss({ theme: withCover('everywhere'), palette: null, cover: red });
    expect(valueIn(css, ':root .player-lyrics-full.player-lyrics-full [data-theme]', BG)).toBe(red.colors.background);
    expect(css).toMatch(/\.player-lyrics-full\.player-lyrics-full > \[data-theme\] \{\s*background-color: var\(--tempo-colors-background-neutral-primary-default\);/);
  });
});
