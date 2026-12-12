import { describe, expect, test } from 'bun:test';
import { contrastRatio, parseHex, rgbToHsl } from '../src/shared/color';
import { averageRgb, coverPalette, vividRgb, type Rgb } from '../src/shared/cover-palette';
import { CONTRAST_ACCENT_MIN, CONTRAST_TEXT_MIN } from '../src/shared/theme-model';

const hslOf = (hex: string) => rgbToHsl(parseHex(hex)!);

describe('coverPalette', () => {
  test('cream cover in cover mode gives a light base and dark text', () => {
    const p = coverPalette([240, 230, 200], 'cover');
    expect(p.base).toBe('light');
    expect(p.colors.text).toBe('#000000');
    expect(contrastRatio(p.colors.text!, p.colors.background!)).toBeGreaterThanOrEqual(CONTRAST_TEXT_MIN);
  });

  test('a dark cover in cover mode keeps its colour as the background, with light text', () => {
    const p = coverPalette([30, 40, 90], 'cover');
    expect(p.base).toBe('dark');
    expect(p.colors.background).toBe('#1e285a');
    expect(p.colors.text).toBe('#ffffff');
  });

  test('cover-dark keeps the hue near black', () => {
    const p = coverPalette([200, 40, 40], 'cover-dark');
    expect(p.base).toBe('dark');
    const bg = hslOf(p.colors.background!);
    expect(bg.l).toBeCloseTo(0.12, 1);
    expect(Math.min(Math.abs(bg.h - 0), 360 - bg.h)).toBeLessThan(5);
    expect(p.colors.text).toBe('#ffffff');
  });

  test('a light cover in cover-dark mode still gives a dark background', () => {
    const p = coverPalette([250, 240, 120], 'cover-dark');
    expect(p.base).toBe('dark');
    expect(hslOf(p.colors.background!).l).toBeLessThan(0.2);
  });

  const samples: Rgb[] = [[200, 40, 40], [240, 230, 200], [30, 40, 90], [20, 160, 60], [250, 200, 0]];
  for (const mode of ['cover', 'cover-dark'] as const) {
    test(`accent reaches 3:1 on its background (${mode})`, () => {
      for (const rgb of samples) {
        const p = coverPalette(rgb, mode);
        expect({ rgb, ratio: contrastRatio(p.colors.accent!, p.colors.background!) >= CONTRAST_ACCENT_MIN }).toEqual({ rgb, ratio: true });
      }
    });
  }

  test('the accent keeps the cover\'s hue', () => {
    const p = coverPalette([20, 160, 60], 'cover-dark');
    expect(Math.abs(hslOf(p.colors.accent!).h - rgbToHsl({ r: 20, g: 160, b: 60 }).h)).toBeLessThan(3);
    expect(hslOf(p.colors.accent!).s).toBeGreaterThanOrEqual(0.6);
  });

  test('the accent comes from the most vivid colour, not the average', () => {
    // "simp": a pink-grey cover with a neon pink word.
    const p = coverPalette([120, 100, 104], 'cover-dark', [255, 80, 220]);
    const vividHue = rgbToHsl({ r: 255, g: 80, b: 220 }).h;
    expect(Math.abs(hslOf(p.colors.accent!).h - vividHue)).toBeLessThan(5);
    expect(contrastRatio(p.colors.accent!, p.colors.background!)).toBeGreaterThanOrEqual(CONTRAST_ACCENT_MIN);
  });

  test('a black-and-white cover still gets its own, neutral accent', () => {
    for (const mode of ['cover', 'cover-dark'] as const) {
      for (const rgb of [[128, 128, 130], [10, 10, 10], [235, 235, 235]] as Rgb[]) {
        const p = coverPalette(rgb, mode, null);
        expect(p.colors.accent).toBeDefined();
        expect(hslOf(p.colors.accent!).s).toBeLessThan(0.3);
        expect(contrastRatio(p.colors.accent!, p.colors.background!)).toBeGreaterThanOrEqual(CONTRAST_ACCENT_MIN);
      }
    }
  });
});

describe('vividRgb', () => {
  /** A BGRA bitmap from RGB pixels. */
  const bitmap = (pixels: Rgb[]) => new Uint8Array(pixels.flatMap(([r, g, b]) => [b, g, r, 255]));

  test('finds a small neon word on a grey cover', () => {
    const pixels: Rgb[] = [...Array(90).fill([120, 100, 104]), ...Array(10).fill([250, 90, 220])];
    const vivid = vividRgb(bitmap(pixels))!;
    expect(Math.abs(rgbToHsl({ r: vivid[0], g: vivid[1], b: vivid[2] }).h - rgbToHsl({ r: 250, g: 90, b: 220 }).h)).toBeLessThan(5);
  });

  test('the colour covering more of the cover wins over a single bright pixel', () => {
    const pixels: Rgb[] = [...Array(60).fill([30, 60, 200]), ...Array(2).fill([255, 0, 0]), ...Array(38).fill([20, 20, 20])];
    const [r, g, b] = vividRgb(bitmap(pixels))!;
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  test('a pale glow on a grey cover still counts (the real "simp" cover)', () => {
    const pixels: Rgb[] = [...Array(95).fill([110, 97, 103]), ...Array(5).fill([249, 208, 252])];
    const vivid = vividRgb(bitmap(pixels));
    expect(vivid).not.toBeNull();
    expect(rgbToHsl({ r: vivid![0], g: vivid![1], b: vivid![2] }).h).toBeGreaterThan(270);
  });

  test('no colourful pixel: null', () => {
    expect(vividRgb(bitmap([...Array(50).fill([128, 128, 128]), ...Array(50).fill([0, 0, 0]), [255, 255, 255]]))).toBeNull();
  });
});

describe('averageRgb', () => {
  test('averageRgb reads BGRA', () => {
    expect(averageRgb(new Uint8Array([0, 0, 255, 255, 255, 0, 0, 255]))).toEqual([128, 0, 128]);
  });

  test('an empty buffer gives null', () => {
    expect(averageRgb(new Uint8Array(0))).toBeNull();
  });
});
