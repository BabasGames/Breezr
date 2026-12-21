import { describe, expect, test } from 'bun:test';
import { DEFAULT_CONFIG, validateConfig } from '../src/shared/config-schema';

describe('validateConfig', () => {
  test('non-object input gives defaults with a warning', () => {
    for (const raw of [null, 42, 'x', []]) {
      const { config, warnings } = validateConfig(raw);
      expect(config).toEqual(DEFAULT_CONFIG);
      expect(warnings.length).toBe(1);
    }
  });

  test('empty object gives defaults without warnings', () => {
    expect(validateConfig({})).toEqual({ config: DEFAULT_CONFIG, warnings: [] });
  });

  test('keeps a valid legacy upstream config', () => {
    const { config, warnings } = validateConfig({
      status_name: 'title_and_artists', tooltip_text: 'app_version', dont_close_to_tray: true, window_width: 1280, window_height: 720,
    });
    expect(config.status_name).toBe('title_and_artists');
    expect(config.tooltip_text).toBe('app_version');
    expect(config.dont_close_to_tray).toBe(true);
    expect(config.window_width).toBe(1280);
    expect(warnings).toEqual([]);
  });

  test('converts numeric strings for window sizes, drops nonsense', () => {
    const { config } = validateConfig({ window_width: '1920', window_height: 'tall' });
    expect(config.window_width).toBe(1920);
    expect(config.window_height).toBeUndefined();
  });

  test('replaces invalid fields and keeps the valid ones', () => {
    const { config, warnings } = validateConfig({ status_name: 'nope', dont_close_to_tray: 'yes', language: 'fr' });
    expect(config.status_name).toBe(DEFAULT_CONFIG.status_name);
    expect(config.dont_close_to_tray).toBe(false);
    expect(config.language).toBe('fr');
    expect(warnings.length).toBe(2);
  });

  test('unknown language falls back to auto', () => {
    expect(validateConfig({ language: 'sv' }).config.language).toBe('auto');
  });

  test('partial theme is completed with defaults and colors are normalized', () => {
    const { config } = validateConfig({ theme: { enabled: true, colors: { accent: '#F0F' } } });
    expect(config.theme.enabled).toBe(true);
    expect(config.theme.colors.accent).toBe('#ff00ff');
    expect(config.theme.colors.background).toBe(DEFAULT_CONFIG.theme.colors.background);
    expect(config.theme.derivation).toBe('mix');
  });

  test('theme overrides keep only managed variables with valid colors', () => {
    const { config } = validateConfig({
      theme: { overrides: { '--color-divider-main': '#ABC', '--color-intent-error': '#000000', '--color-bg-main': 'red' } },
    });
    expect(config.theme.overrides).toEqual({ '--color-divider-main': '#aabbcc' });
  });

  test('user presets are validated, broken or built-in ones dropped', () => {
    const good = { id: 'user-1', name: 'Mine', base: 'light', derivation: 'hsl', colors: { accent: '#111111', background: '#eeeeee', text: '#222222' }, overrides: {} };
    const { config } = validateConfig({
      theme: { presets: [good, { id: 'user-2', name: '' }, { id: 'deezer', name: 'Deezer' }, 'junk'] },
    });
    expect(config.theme.presets).toEqual([good]);
  });

  test('does not share objects with DEFAULT_CONFIG', () => {
    const { config } = validateConfig({});
    config.theme.colors.accent = '#000000';
    expect(DEFAULT_CONFIG.theme.colors.accent).not.toBe('#000000');
  });
});

describe('theme sources (v2.1)', () => {
  test('a v2.0 config without the new fields reads without warnings', () => {
    const { config, warnings } = validateConfig({ theme: { enabled: true, base: 'dark', colors: { accent: '#a238ff' } } });
    expect(warnings).toEqual([]);
    expect(config.theme.source).toBe('manual');
    expect(config.theme.sourcePaths).toEqual({ caelestia: '', pywal: '' });
  });

  test('valid values are kept', () => {
    const { config, warnings } = validateConfig({
      theme: { source: 'caelestia', sourcePaths: { caelestia: '/x/scheme.json', pywal: '' } },
    }, { home: '/home/u' });
    expect(warnings).toEqual([]);
    expect(config.theme.source).toBe('caelestia');
    expect(config.theme.sourcePaths).toEqual({ caelestia: '/x/scheme.json', pywal: '' });
  });

  test('unknown source falls back to manual with a warning', () => {
    const { config, warnings } = validateConfig({ theme: { source: 'spotify' } });
    expect(config.theme.source).toBe('manual');
    expect(warnings.length).toBe(1);
  });

  test('~/ paths are expanded with the given home', () => {
    const { config } = validateConfig({ theme: { sourcePaths: { pywal: '~/.cache/wal/colors.json' } } }, { home: '/home/u' });
    expect(config.theme.sourcePaths.pywal).toBe('/home/u/.cache/wal/colors.json');
  });

  test('without a home, a ~/ path becomes the default with a warning', () => {
    const { config, warnings } = validateConfig({ theme: { sourcePaths: { pywal: '~/x.json' } } });
    expect(config.theme.sourcePaths.pywal).toBe('');
    expect(warnings.length).toBe(1);
  });

  test('invalid paths are replaced by the default with a warning; unknown keys are dropped', () => {
    const { config, warnings } = validateConfig({
      theme: { sourcePaths: { caelestia: 'relative/scheme.json', pywal: 42, matugen: '/x' } },
    }, { home: '/home/u' });
    expect(config.theme.sourcePaths).toEqual({ caelestia: '', pywal: '' });
    expect(warnings.length).toBe(2);
  });
});

describe('animate_sidebar', () => {
  test('on by default, also for older configs', () => {
    expect(DEFAULT_CONFIG.animate_sidebar).toBe(true);
    const { config, warnings } = validateConfig({ status_name: 'song_title' });
    expect(config.animate_sidebar).toBe(true);
    expect(warnings).toEqual([]);
  });
  test('can be turned off', () => expect(validateConfig({ animate_sidebar: false }).config.animate_sidebar).toBe(false));
  test('must be a boolean', () => {
    const { config, warnings } = validateConfig({ animate_sidebar: 'no' });
    expect(config.animate_sidebar).toBe(true);
    expect(warnings.length).toBe(1);
  });
});

describe.each([['live_link'], ['live_link_discord'], ['live_link_show_viewers']] as const)('%s', (key) => {
  test('off by default, also for older configs', () => {
    expect(DEFAULT_CONFIG[key]).toBe(false);
    const { config, warnings } = validateConfig({ status_name: 'song_title' });
    expect(config[key]).toBe(false);
    expect(warnings).toEqual([]);
  });
  test('can be turned on', () => expect(validateConfig({ [key]: true }).config[key]).toBe(true));
  test('must be a boolean', () => {
    const { config, warnings } = validateConfig({ [key]: 'yes' });
    expect(config[key]).toBe(false);
    expect(warnings.length).toBe(1);
  });
});

describe('cover colours and calm lyrics settings', () => {
  test('a config without the new fields gets them off', () => {
    const { config } = validateConfig({});
    expect(config.theme.cover).toEqual({ enabled: false, mode: 'cover-dark', scope: 'everywhere' });
    expect(config.lyrics_calm).toBe(false);
    expect(config.lyrics_lrclib).toBe(false);
    expect(Object.values(config.lyrics_calm_hide).every((v) => v === true)).toBe(true);
    expect(Object.keys(config.lyrics_calm_hide)).toEqual(['share', 'viewers', 'no_music', 'close', 'report', 'translate', 'source']);
  });

  test('invalid cover values fall back with a warning', () => {
    const { config, warnings } = validateConfig({ theme: { cover: { mode: 'x', scope: 1 } } });
    expect(config.theme.cover).toEqual({ enabled: false, mode: 'cover-dark', scope: 'everywhere' });
    expect(warnings.length).toBe(2);
  });

  test('one hidden button can be turned off', () => {
    const { config } = validateConfig({ lyrics_calm: true, lyrics_calm_hide: { close: false }, lyrics_lrclib: true });
    expect(config.lyrics_lrclib).toBe(true);
    expect(config.lyrics_calm).toBe(true);
    expect(config.lyrics_calm_hide.close).toBe(false);
    expect(config.lyrics_calm_hide.share).toBe(true);
  });
});
