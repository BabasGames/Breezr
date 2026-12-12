import { averageRgb, vividRgb, type CoverColours } from '../shared/cover-palette';

// No Electron import here: fetching and decoding are injected (and faked in tests).

/** Deezer's CDN serves any size: a 64 px cover is a few KB and enough for an average colour. */
export function thumbnailUrl(coverUrl: string): string {
  return coverUrl.replace('/256x256-', '/64x64-');
}

// The URL is built from what Deezer's page reports, and the page is the less trusted side: only a cover on
// Deezer's image CDN, in the exact shape Breezr builds, is ever fetched by the main process.
const COVER_HOST = 'e-cdns-images.dzcdn.net';
const COVER_PATH = /^\/images\/(cover|talk|misc)\/[0-9a-f]{32}\/\d{2,4}x\d{2,4}-[0-9a-z-]+\.jpg$/;

export function isCoverUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.hostname === COVER_HOST && url.port === '' && !url.username && !url.password
    && url.search === '' && COVER_PATH.test(url.pathname);
}

/**
 * Follows the playing track's cover and reports its colours once per change: null when nothing is loaded
 * or the cover cannot be read. Colours are cached by URL, so going back to a track costs no download; an answer
 * for a cover that is no longer playing is dropped.
 */
export function createCoverTracker(deps: {
  fetchBitmap(url: string): Promise<Uint8Array>;
  onColour(colours: CoverColours | null): void;
  wanted(): boolean;
  cacheSize?: number;
  /** Which URLs may be fetched (default: isCoverUrl); anything else counts as no cover. */
  accept?(url: string): boolean;
}): { track(coverUrl: string | null): void } {
  const cacheSize = deps.cacheSize ?? 50;
  const accept = deps.accept ?? isCoverUrl;
  const cache = new Map<string, CoverColours>();
  let current: string | null = null;
  let reported: string | undefined;

  const report = (colours: CoverColours | null) => {
    const key = JSON.stringify(colours);
    if (key === reported) return;
    reported = key;
    deps.onColour(colours);
  };
  const remember = (url: string, colours: CoverColours) => {
    cache.delete(url);
    cache.set(url, colours);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value!);
  };

  return {
    track(coverUrl) {
      const url = coverUrl && deps.wanted() && accept(coverUrl) ? coverUrl : null;
      if (url === current) return;
      current = url;
      if (!url) return report(null);
      const known = cache.get(url);
      if (known) {
        remember(url, known);
        return report(known);
      }
      deps.fetchBitmap(url).then((bitmap) => {
        const average = averageRgb(bitmap);
        const colours = average ? { average, vivid: vividRgb(bitmap) } : null;
        if (colours) remember(url, colours);
        if (current === url) report(colours);
      }, () => {
        if (current === url) report(null);
      });
    },
  };
}
