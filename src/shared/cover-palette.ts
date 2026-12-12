import { contrastRatio, hslToRgb, rgbToHsl, toHex } from './color';
import type { ExternalPalette } from './palette';
import { CONTRAST_ACCENT_MIN, type CoverMode } from './theme-model';

// No Node imports: the live page (web/) uses this module too, so both give the same colours for a cover.

export type Rgb = [number, number, number];
/** What a cover gives: its average colour (the background) and its most vivid one (the accent; null if none). */
export interface CoverColours { average: Rgb; vivid: Rgb | null }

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

/** Lightness steps away from `background` until `colour(l)` stands out on it (3:1); null if none does. */
function readable(colour: (l: number) => string, background: string, lightBackground: boolean): string | null {
  const steps = lightBackground ? [0.45, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15] : [0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9];
  // A mid-tone background may need the other direction.
  const other = lightBackground ? [0.6, 0.7, 0.8, 0.9] : [0.4, 0.3, 0.2, 0.1];
  for (const l of [...steps, ...other]) {
    const accent = colour(l);
    if (contrastRatio(accent, background) >= CONTRAST_ACCENT_MIN) return accent;
  }
  return null;
}

/**
 * The accent: the cover's most vivid colour (or its average's hue), made vivid enough and readable on the background.
 * A cover with no colour at all gets a near-neutral accent tinted by its average, so it still belongs to the cover.
 */
function accentFor(average: Rgb, vivid: Rgb | null | undefined, background: string, lightBackground: boolean): string {
  const source = vivid ?? (chroma(average) >= GREY_CHROMA ? average : null);
  if (source) {
    const s = Math.max(0.6, rgbToHsl({ r: source[0], g: source[1], b: source[2] }).s);
    const accent = readable((l) => hex(fromHsl(hueOf(source), s, l)), background, lightBackground);
    if (accent) return accent;
  }
  const tint = Math.min(0.25, chroma(average) * 2);
  return readable((l) => hex(fromHsl(hueOf(average), tint, l)), background, lightBackground)
    ?? (lightBackground ? '#000000' : '#ffffff');
}

/**
 * The theme a cover gives: its average colour (or its dark version) as the background, readable text, and an
 * accent from its most vivid colour (`vivid`; undefined = use the average's hue).
 */
export function coverPalette(rgb: Rgb, mode: CoverMode, vivid?: Rgb | null): ExternalPalette {
  const bgRgb = mode === 'cover-dark' ? darkened(rgb) : rgb;
  const light = mode === 'cover' && luminance(rgb) > LIGHT_LUMINANCE;
  const background = hex(bgRgb);
  const text = contrastRatio('#000000', background) >= contrastRatio('#ffffff', background) ? '#000000' : '#ffffff';
  return { base: light ? 'light' : 'dark', colors: { background, text, accent: accentFor(rgb, vivid, background, light) } };
}

/** Pixels below this chroma are greys (JPEG noise stays under it): they never make the accent. */
const VIVID_CHROMA = 0.12;

/**
 * The cover's most vivid colour: pixels are grouped by hue (30° each), each group weighs the sum of its pixels'
 * chroma squared (so a large coloured area beats one bright pixel, and colour beats grey), and the heaviest group
 * gives the average of its pixels. Null when the cover has no colourful pixel.
 */
export function vividRgb(bgra: Uint8Array): Rgb | null {
  const groups = new Map<number, { weight: number; r: number; g: number; b: number; n: number }>();
  for (let i = 0; i + 3 < bgra.length; i += 4) {
    const px: Rgb = [bgra[i + 2], bgra[i + 1], bgra[i]];
    const c = chroma(px);
    if (c < VIVID_CHROMA) continue;
    const key = Math.floor(hueOf(px) / 30) % 12;
    const group = groups.get(key) ?? { weight: 0, r: 0, g: 0, b: 0, n: 0 };
    group.weight += c * c;
    group.r += px[0];
    group.g += px[1];
    group.b += px[2];
    group.n++;
    groups.set(key, group);
  }
  let best: { weight: number; r: number; g: number; b: number; n: number } | null = null;
  for (const group of groups.values()) if (!best || group.weight > best.weight) best = group;
  return best ? [best.r / best.n, best.g / best.n, best.b / best.n].map(Math.round) as Rgb : null;
}

/** Average colour of a BGRA bitmap (Electron's `toBitmap()`); null when empty. */
export function averageRgb(bgra: Uint8Array): Rgb | null {
  const n = Math.floor(bgra.length / 4);
  if (n === 0) return null;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < n * 4; i += 4) { b += bgra[i]; g += bgra[i + 1]; r += bgra[i + 2]; }
  return [r / n, g / n, b / n].map(Math.round) as Rgb;
}
