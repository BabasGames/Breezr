import { describe, expect, test } from 'bun:test';
import { contrastRatio, parseHex, rgbToHsl } from '../src/shared/color';
import { averageRgb, coverPalette, type Rgb } from '../src/shared/cover-palette';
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

  test('grey cover gives no accent', () => {
    expect(coverPalette([128, 128, 130], 'cover').colors.accent).toBeUndefined();
    expect(coverPalette([10, 10, 10], 'cover-dark').colors.accent).toBeUndefined();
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
