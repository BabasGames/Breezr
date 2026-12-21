import type { LyricsResult } from '../../src/shared/live';
import { parseLrc } from '../../src/shared/lrc';

const USER_AGENT = 'Breezr (https://github.com/BabasGames/Breezr)';
const DURATION_TOLERANCE_SEC = 3;

export interface LyricsQuery { artist: string; title: string; album: string; durationSec: number }

interface LrclibRecord { duration?: number; syncedLyrics?: string | null; plainLyrics?: string | null }

function toResult(record: LrclibRecord | undefined): LyricsResult {
  if (record?.syncedLyrics) {
    const lines = parseLrc(record.syncedLyrics);
    if (lines.length > 0) return { kind: 'synced', lines };
  }
  if (record?.plainLyrics?.trim()) return { kind: 'plain', text: record.plainLyrics };
  return { kind: 'none' };
}

/**
 * Lyrics from LRCLIB, looked up once per track: every viewer of every link shares the cache. A failure
 * (network, timeout, bad answer) gives `none` and is not cached, so the next viewer tries again.
 */
export function createLyricsService(opts: {
  fetch: typeof fetch; base?: string; now?: () => number; ttlMs?: number; max?: number; timeoutMs?: number;
}) {
  const base = opts.base ?? 'https://lrclib.net';
  const now = opts.now ?? Date.now;
  const ttlMs = opts.ttlMs ?? 86_400_000;
  const max = opts.max ?? 5000;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const cache = new Map<string, { at: number; result: LyricsResult }>();
  // A track change reaches every viewer at once: concurrent misses share one LRCLIB request.
  const inFlight = new Map<string, Promise<{ result: LyricsResult; ok: boolean }>>();

  async function call(path: string, params: Record<string, string>): Promise<Response> {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    try {
      // The race bounds the wait even if a fetch implementation ignores the abort signal.
      return await Promise.race([
        opts.fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) }),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookup(q: LyricsQuery): Promise<LyricsResult> {
    const exact = await call('/api/get', {
      artist_name: q.artist, track_name: q.title, album_name: q.album, duration: String(q.durationSec),
    });
    if (exact.ok) return toResult((await exact.json()) as LrclibRecord);
    if (exact.status !== 404) throw new Error(`LRCLIB ${exact.status}`);
    const search = await call('/api/search', { artist_name: q.artist, track_name: q.title });
    if (!search.ok) throw new Error(`LRCLIB ${search.status}`);
    const records = (await search.json()) as LrclibRecord[];
    const match = Array.isArray(records)
      ? records.find((r) => typeof r.duration === 'number' && Math.abs(r.duration - q.durationSec) <= DURATION_TOLERANCE_SEC)
      : undefined;
    return toResult(match);
  }

  /** `ok: false` = the lookup failed (network, timeout, bad answer): not cached here, and not to be cached by callers. */
  async function lookupOnce(q: LyricsQuery, key: string): Promise<{ result: LyricsResult; ok: boolean }> {
    try {
      const result = await lookup(q);
      cache.delete(key);
      cache.set(key, { at: now(), result });
      // Maps keep insertion order: the first key is the oldest entry.
      if (cache.size > max) cache.delete(cache.keys().next().value as string);
      return { result, ok: true };
    } catch {
      return { result: { kind: 'none' }, ok: false };
    }
  }

  async function lookupCached(q: LyricsQuery): Promise<{ result: LyricsResult; ok: boolean }> {
    const key = [q.artist, q.title, q.album, q.durationSec].join('\u0000').toLowerCase();
    const hit = cache.get(key);
    if (hit && now() - hit.at <= ttlMs) return { result: hit.result, ok: true };
    let pending = inFlight.get(key);
    if (!pending) {
      pending = lookupOnce(q, key).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  return {
    lookup: lookupCached,
    async get(q: LyricsQuery): Promise<LyricsResult> {
      return (await lookupCached(q)).result;
    },
  };
}
