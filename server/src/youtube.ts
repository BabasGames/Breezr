import { readFile, rename, writeFile } from 'node:fs/promises';
import {
  bareTitle, isTopicChannelOf, normalizeName, parseIsoDuration, pickOfficial, pickTopic, type Pick, type TrackQuery, type YtVideo,
} from './youtube-pick';

/** `dailyLimit`: no new search before YouTube's next day (see `nextQuotaDay`); known tracks still play. */
export type VideoAnswer = ({ status: 'found' } & Pick) | { status: 'none' } | { status: 'unavailable'; dailyLimit?: true };

/** `ratio`: null when YouTube does not know it, missing on entries saved before it was asked for. */
interface TrackEntry { videoId: string | null; kind?: 'clip' | 'audio'; ratio?: number | null; isrc?: string; fetchedAt: number; usedAt: number }
/** `strict`: found with the " - Topic" check (older entries may name a fan channel and are looked up again). */
interface TopicEntry { channelId: string | null; fetchedAt: number; usedAt: number; strict?: true }
/** Today's spending, kept with the cache: a restart must not forget it (it did, and the day's searches ran out). */
interface Spent { day: string; units: number; searches: number; blocked?: true; searchesBlocked?: true }
interface CacheFile { tracks: Record<string, TrackEntry>; topics: Record<string, TopicEntry>; spent?: Spent }

const API = 'https://www.googleapis.com/youtube/v3';
const DAY_MS = 86_400_000;
// YouTube API Services policies: API data is refreshed or deleted after 30 days.
const KEEP_MS = 30 * DAY_MS;
const RETRY_NONE_MS = 7 * DAY_MS;
const SEARCH_UNITS = 100;
const VIDEOS_UNITS = 1;
// The same price for 50 results as for 10: the official audio is often among them, sparing two more searches.
const MAX_RESULTS = '50';
// YouTube's own cap on searches, apart from units (`Search Queries per day`).
const SEARCHES_PER_DAY = 100;

/**
 * Anyone can publish any state on their own link: a track id alone would let a fake "505" titled otherwise
 * poison every link's 505. The answer is tied to what was searched for.
 */
const cacheKey = (q: TrackQuery) => [q.trackId, normalizeName(q.artist), normalizeName(bareTitle(q.title)), q.durationSec].join('|');
// Deezer reports a track's length a second off now and then: still the same track. Within the clip tolerance, so a
// video picked for one length also fits the other.
const DURATION_SLACK_SEC = 2;

class Unavailable extends Error {
  constructor(message: string, readonly dailyLimit = false) { super(message); }
}

/** YouTube gives the size of an embed that fits in the box asked for: its shape is the video's. */
function shapeOf(player: Record<string, unknown> | undefined): number | undefined {
  const ratio = Number(player?.embedWidth) / Number(player?.embedHeight);
  return Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 1000) / 1000 : undefined;
}

const found = (videoId: string, entry: TrackEntry): VideoAnswer =>
  ({ status: 'found', videoId, kind: entry.kind ?? 'audio', ratio: entry.ratio ?? undefined });

/** The day YouTube counts quota in: it resets at midnight in California. */
const quotaDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(t);

/** When YouTube's next day starts (midnight in California), as a timestamp. */
export function nextQuotaDay(t: number): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(t).map((p) => [p.type, Number(p.value)]));
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(t / 1000) * 1000;
  return Date.UTC(parts.year, parts.month - 1, parts.day + 1) - offset;
}

/**
 * Finds the official YouTube video of a track (Data API v3), at most once per track: answers are kept on disk,
 * re-checked after 30 days. Never spends past `dailyBudget` units, and the key never reaches a log line.
 */
export function createVideoService(opts: {
  fetch: typeof fetch; key: string | null; file: string; now?: () => number; timeoutMs?: number; dailyBudget?: number;
  /** Units only the owner's own links may spend: strangers cannot leave them without music for the day. */
  reserve?: number;
  dailySearches?: number;
  /** Searches kept for the owner's own links, as `reserve` for units. */
  searchReserve?: number;
  log?: (msg: string) => void;
}) {
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const budget = opts.dailyBudget ?? 9500;
  const reserve = opts.reserve ?? 4000;
  const dailySearches = opts.dailySearches ?? SEARCHES_PER_DAY;
  const searchReserve = opts.searchReserve ?? 30;
  const log = opts.log ?? ((msg: string) => console.error(msg));
  let cache: CacheFile = { tracks: {}, topics: {} };
  const inFlight = new Map<string, Promise<VideoAnswer>>();
  let dirty = false;
  let writing: Promise<void> | null = null;

  /** Today's spending; a new day starts from zero. */
  const spent = (): Spent => {
    const today = quotaDay(now());
    if (cache.spent?.day !== today) cache.spent = { day: today, units: 0, searches: 0 };
    return cache.spent;
  };

  function spend(cost: number, priority: boolean, search: boolean) {
    const s = spent();
    // Google said the day's quota (or its searches) is gone: no such call before its next day.
    if (s.blocked || (search && s.searchesBlocked)) throw new Unavailable('quota exceeded', true);
    if (s.units + cost > (priority ? budget : budget - reserve)) throw new Unavailable('daily budget reached', true);
    if (search && s.searches >= (priority ? dailySearches : dailySearches - searchReserve)) throw new Unavailable('daily searches reached', true);
    s.units += cost;
    if (search) s.searches++;
    dirty = true;
  }

  async function call(path: 'search' | 'videos', params: Record<string, string>, cost: number, priority: boolean): Promise<Record<string, unknown>> {
    spend(cost, priority, path === 'search');
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('key', opts.key as string);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    let res: Response;
    try {
      res = await Promise.race([opts.fetch(url, { signal: AbortSignal.timeout(timeoutMs) }), timeout]);
    } catch (e) {
      // Error messages can quote the URL, and the URL holds the key: log only the kind of failure.
      log(`youtube: ${path} failed (${e instanceof Error && e.message === 'timeout' ? 'timeout' : 'network error'})`);
      throw new Unavailable('network');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      let reason = '';
      try {
        const body = (await res.json()) as { error?: { errors?: { reason?: string }[] } };
        reason = body.error?.errors?.[0]?.reason ?? '';
      } catch {
        // No JSON body: the status says enough.
      }
      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') spent().blocked = true;
      // The search cap answers 429 rateLimitExceeded: asking again before tomorrow only gets refused.
      if (path === 'search' && res.status === 429) spent().searchesBlocked = true;
      if (res.status === 429 || res.status === 403) void persist();
      log(`youtube: ${path} answered ${res.status}${reason ? ` (${reason})` : ''}`);
      throw new Unavailable(`http ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async function videos(ids: string[], priority: boolean): Promise<YtVideo[]> {
    if (ids.length === 0) return [];
    const body = await call('videos', {
      part: 'contentDetails,status,snippet,player', id: ids.join(','), maxWidth: '1000', maxHeight: '1000',
    }, VIDEOS_UNITS, priority);
    const items = Array.isArray(body.items) ? body.items as Record<string, Record<string, unknown>>[] : [];
    return items.map((item) => ({
      id: String(item.id),
      durationSec: parseIsoDuration(String(item.contentDetails?.duration ?? '')),
      embeddable: item.status?.embeddable === true,
      channelTitle: String(item.snippet?.channelTitle ?? ''),
      title: String(item.snippet?.title ?? ''),
      description: String(item.snippet?.description ?? ''),
      ratio: shapeOf(item.player),
    }));
  }

  async function searchVideos(params: Record<string, string>, priority: boolean): Promise<YtVideo[]> {
    const body = await call('search', { part: 'id', type: 'video', maxResults: MAX_RESULTS, ...params }, SEARCH_UNITS, priority);
    const items = Array.isArray(body.items) ? body.items as { id?: { videoId?: string } }[] : [];
    return videos(items.map((i) => i.id?.videoId).filter((id): id is string => typeof id === 'string'), priority);
  }

  async function topicChannel(artist: string, priority: boolean): Promise<string | null> {
    const key = normalizeName(artist);
    const known = cache.topics[key];
    const fresh = known?.strict && now() - known.fetchedAt <= (known.channelId ? KEEP_MS : RETRY_NONE_MS);
    if (known && fresh) {
      known.usedAt = now();
      return known.channelId;
    }
    const body = await call('search', { part: 'snippet', type: 'channel', maxResults: '5', q: `${artist} - Topic` }, SEARCH_UNITS, priority);
    const items = Array.isArray(body.items) ? body.items as { id?: { channelId?: string }; snippet?: { title?: string } }[] : [];
    const match = items.find((i) => typeof i.id?.channelId === 'string' && isTopicChannelOf(i.snippet?.title ?? '', artist));
    const channelId = match?.id?.channelId ?? null;
    cache.topics[key] = { channelId, fetchedAt: now(), usedAt: now(), strict: true };
    return channelId;
  }

  async function search(q: TrackQuery, priority: boolean): Promise<Pick | null> {
    const title = bareTitle(q.title);
    const results = await searchVideos({ q: `${q.artist} ${title}` }, priority);
    const official = pickOfficial(results, q) ?? pickTopic(results, q);
    if (official) return official;
    // Last resort, two more searches: the artist's YouTube Music channel, then the track in it.
    const channelId = await topicChannel(q.artist, priority);
    if (!channelId) return null;
    return pickTopic(await searchVideos({ q: title, channelId }, priority), q);
  }

  /**
   * The cached answer for this track: under its own key, or under one for the same track with a length a second
   * off, or for the same recording (ISRC) on another release, such as the single and the album. Artist and title
   * must match as well: a made-up state carrying a real ISRC cannot pass its own video off as that track's. Only a
   * found video is shared this way: a search made up to find nothing must not leave the real track without music.
   */
  function findKnown(q: TrackQuery): [string, TrackEntry | undefined] {
    const key = cacheKey(q);
    if (cache.tracks[key]) return [key, cache.tracks[key]];
    const artist = normalizeName(q.artist);
    const title = normalizeName(bareTitle(q.title));
    for (const [k, entry] of Object.entries(cache.tracks)) {
      const [id, a, t, d] = k.split('|');
      if (!entry.videoId || a !== artist || t !== title || Math.abs(Number(d) - q.durationSec) > DURATION_SLACK_SEC) continue;
      if (id === q.trackId || (q.isrc !== undefined && entry.isrc === q.isrc)) return [k, entry];
    }
    return [key, undefined];
  }

  /** A known video, checked for one unit: still there and embeddable, or null. */
  async function recheck(videoId: string, priority: boolean): Promise<YtVideo | null> {
    const [video] = await videos([videoId], priority);
    return video?.id === videoId && video.embeddable ? video : null;
  }

  async function resolve(q: TrackQuery, key: string, mayPay: (() => boolean) | undefined, priority: boolean): Promise<VideoAnswer> {
    const known = cache.tracks[key];
    try {
      const video = known?.videoId ? await recheck(known.videoId, priority) : null;
      if (video) {
        known.fetchedAt = known.usedAt = now();
        known.ratio = video.ratio ?? null;
        await persist();
        return found(video.id, known);
      }
      // A full search costs 100 to 300 units: the caller decides whether this requester may spend them.
      if (mayPay && !mayPay()) return { status: 'unavailable' };
      const pick = await search(q, priority);
      cache.tracks[key] = { videoId: pick?.videoId ?? null, kind: pick?.kind, ratio: pick?.ratio ?? null, ...(q.isrc ? { isrc: q.isrc } : {}), fetchedAt: now(), usedAt: now() };
      // Saved before answering: a restart right after a paid search must not pay for it again.
      await persist();
      return pick ? { status: 'found', ...pick } : { status: 'none' };
    } catch (e) {
      if (!(e instanceof Unavailable)) log('youtube: lookup failed');
      const dailyLimit = e instanceof Unavailable && e.dailyLimit;
      // Only its shape was missing: the video plays all the same.
      if (known?.videoId && now() - known.fetchedAt <= KEEP_MS) return found(known.videoId, known);
      return dailyLimit ? { status: 'unavailable', dailyLimit } : { status: 'unavailable' };
    }
  }

  function purge() {
    const limit = now() - KEEP_MS;
    for (const store of [cache.tracks, cache.topics] as Record<string, { usedAt: number }>[]) {
      for (const [k, entry] of Object.entries(store)) {
        if (entry.usedAt < limit) {
          delete store[k];
          dirty = true;
        }
      }
    }
  }

  /** One write at a time, as in LiveStore: a failed write is logged and retried with the next change. */
  function persist(): Promise<void> {
    dirty = true;
    writing ??= (async () => {
      try {
        while (dirty) {
          dirty = false;
          try {
            await writeFile(`${opts.file}.tmp`, JSON.stringify(cache), { mode: 0o600 });
            await rename(`${opts.file}.tmp`, opts.file);
          } catch (e) {
            log(`youtube: could not save the cache: ${String(e)}`);
            dirty = true;
            break;
          }
        }
      } finally {
        writing = null;
      }
    })();
    return writing;
  }

  return {
    async load(): Promise<void> {
      try {
        const raw = JSON.parse(await readFile(opts.file, 'utf-8')) as Partial<CacheFile>;
        cache = { tracks: raw.tracks ?? {}, topics: raw.topics ?? {}, ...(raw.spent ? { spent: raw.spent } : {}) };
      } catch (e) {
        if ((e as { code?: string }).code !== 'ENOENT') log(`youtube: cache unreadable, starting empty: ${String(e)}`);
      }
      purge();
      if (dirty) await persist();
    },

    /** `mayPay` is asked only before a paid search, never for an answer already known. */
    async lookup(q: TrackQuery, mayPay?: () => boolean, priority = false): Promise<VideoAnswer> {
      // Negative ids are the owner's own uploads: not on YouTube.
      if (q.trackId.startsWith('-')) return { status: 'none' };
      if (!opts.key) return { status: 'unavailable' };
      const [key, known] = findKnown(q);
      // Entries saved before ISRCs were kept learn theirs: the same recording on another release then matches too.
      if (known && q.isrc && !known.isrc) {
        known.isrc = q.isrc;
        void persist();
      }
      if (known) {
        const age = now() - known.fetchedAt;
        if (known.videoId && age <= KEEP_MS && known.ratio !== undefined) {
          // Day precision is enough for the 30-day cleanup: save the date at most once a day.
          if (now() - known.usedAt > DAY_MS) {
            known.usedAt = now();
            void persist();
          }
          return found(known.videoId, known);
        }
        if (!known.videoId && age <= RETRY_NONE_MS) return { status: 'none' };
      }
      let pending = inFlight.get(key);
      if (!pending) {
        pending = resolve(q, key, mayPay, priority).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      return pending;
    },

    unitsToday(): number {
      return spent().units;
    },

    /** New tracks that can still be looked up today (one search each, mostly), and when that starts again. */
    searchesLeft(priority: boolean): { left: number; resetAt: number } {
      const s = spent();
      const left = s.blocked || s.searchesBlocked ? 0 : (priority ? dailySearches : dailySearches - searchReserve) - s.searches;
      return { left: opts.key ? Math.max(0, left) : 0, resetAt: nextQuotaDay(now()) };
    },
  };
}
