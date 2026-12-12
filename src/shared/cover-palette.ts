import { contrastRatio, hslToRgb, rgbToHsl, toHex } from './color';
import type { ExternalPalette } from './palette';
import { CONTRAST_ACCENT_MIN, type CoverMode } from './theme-model';

// No Node imports: the live page (web/) uses this module too, so both give the same colours for a cover.

export type Rgb = [number, number, number];

/** Below this, a cover is grey/black/white: its "hue" is noise, so it gives no accent. */
const GREY_CHROMA = 0.1;
/** A cover's average above this luminance takes dark text, like Deezer's lyrics view. */
const LIGHT_LUMINANCE = 0.45;

export const luminance = ([r, g, b]: Rgb) => {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

/** How colourful the cover really is (HSL saturation overstates pale colours: cream would turn brown). */
const chroma = (rgb: Rgb) => (Math.max(...rgb) - Math.min(...rgb)) / 255;

const hueOf = ([r, g, b]: Rgb) => rgbToHsl({ r, g, b }).h;

const fromHsl = (h: number, s: number, l: number): Rgb => {
  const { r, g, b } = hslToRgb({ h, s, l });
  return [r, g, b].map(Math.round) as Rgb;
};

const hex = ([r, g, b]: Rgb) => toHex({ r, g, b });

/** The cover's hue, close to black: follows the music without lighting up a dark room. */
export function darkened(cover: Rgb): Rgb {
  return fromHsl(hueOf(cover), Math.min(0.6, chroma(cover) * 2), 0.12);
}

/**
 * A vivid version of the cover's hue that stands out on `background` (3:1): lightness moves away from the
 * background until it does. Null for a grey cover.
 */
function accentFor(cover: Rgb, background: string, lightBackground: boolean): string | null {
  if (chroma(cover) < GREY_CHROMA) return null;
  const h = hueOf(cover);
  const s = Math.max(0.6, rgbToHsl({ r: cover[0], g: cover[1], b: cover[2] }).s);
  const steps = lightBackground ? [0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15] : [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];
  // A mid-tone background may need the other direction.
  const other = lightBackground ? [0.6, 0.7, 0.8, 0.9] : [0.4, 0.3, 0.2, 0.1];
  for (const l of [...steps, ...other]) {
    const accent = hex(fromHsl(h, s, l));
    if (contrastRatio(accent, background) >= CONTRAST_ACCENT_MIN) return accent;
  }
  return null;
}

/** The theme a cover gives: its colour (or its dark version), readable text, and an accent from its hue. */
export function coverPalette(rgb: Rgb, mode: CoverMode): ExternalPalette {
  const bgRgb = mode === 'cover-dark' ? darkened(rgb) : rgb;
  const light = mode === 'cover' && luminance(rgb) > LIGHT_LUMINANCE;
  const background = hex(bgRgb);
  const text = contrastRatio('#000000', background) >= contrastRatio('#ffffff', background) ? '#000000' : '#ffffff';
  const accent = accentFor(rgb, background, light);
  return { base: light ? 'light' : 'dark', colors: { background, text, ...(accent ? { accent } : {}) } };
}

/** Average colour of a BGRA bitmap (Electron's `toBitmap()`); null when empty. */
export function averageRgb(bgra: Uint8Array): Rgb | null {
  const n = Math.floor(bgra.length / 4);
  if (n === 0) return null;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < n * 4; i += 4) { b += bgra[i]; g += bgra[i + 1]; r += bgra[i + 2]; }
  return [r / n, g / n, b / n].map(Math.round) as Rgb;
}
