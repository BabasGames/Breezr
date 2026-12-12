import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createVideoService, nextQuotaDay } from '../server/src/youtube';
import type { TrackQuery, YtVideo } from '../server/src/youtube-pick';
import search505 from './fixtures/youtube/505-search.json';
import topic505 from './fixtures/youtube/505-topic.json';
import searchDollar from './fixtures/youtube/dollar-search.json';
import searchLucky from './fixtures/youtube/lucky-search.json';

const KEY = 'AIzaFAKEKEY-not-a-real-one-0123456789ab';
const DAY = 86_400_000;
// 2026-11-07 12:00 UTC (04:00 in California).
const T0 = Date.UTC(2026, 10, 7, 12);

const q505: TrackQuery = { trackId: '4315389', artist: 'Arctic Monkeys', title: '505', durationSec: 253 };
const qDoIWanna: TrackQuery = { trackId: '1', artist: 'Arctic Monkeys', title: 'Do I Wanna Know?', durationSec: 272 };
const qLucky: TrackQuery = { trackId: '66609426', artist: 'Daft Punk', title: 'Get Lucky (feat. Pharrell Williams & Nile Rodgers)', durationSec: 248 };

const all = [...search505, ...topic505, ...searchDollar, ...searchLucky] as YtVideo[];
const iso = (sec: number) => `PT${Math.floor(sec / 60)}M${sec % 60}S`;
const asItem = (v: YtVideo) => ({
  id: v.id, contentDetails: { duration: iso(v.durationSec) }, status: { embeddable: v.embeddable },
  snippet: { channelTitle: v.channelTitle, title: v.title, description: v.description },
  ...(v.ratio ? { player: { embedWidth: String(Math.round(1000 * v.ratio)), embedHeight: '1000' } } : {}),
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A fake YouTube Data API answering from the real fixtures; records every call. */
function fakeYouTube(overrides: {
  videos?: (ids: string[]) => YtVideo[]; fail?: Response; search?: (q: string) => YtVideo[];
  channels?: { id: string; title: string }[]; topicChannelId?: string;
} = {}) {
  const calls: string[] = [];
  const fetch = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(`${url.pathname.split('/').pop()}:${url.searchParams.get('type') ?? ''}:${url.searchParams.get('q') ?? url.searchParams.get('id')}`);
    if (overrides.fail) return overrides.fail.clone();
    if (url.pathname.endsWith('/videos')) {
      const ids = (url.searchParams.get('id') ?? '').split(',');
      const found = overrides.videos ? overrides.videos(ids) : all.filter((v) => ids.includes(v.id));
      return json({ items: found.map(asItem) });
    }
    const q = url.searchParams.get('q') ?? '';
    if (url.searchParams.get('type') === 'channel') {
      if (overrides.channels) return json({ items: overrides.channels.map((c) => ({ id: { channelId: c.id }, snippet: { title: c.title } })) });
      return json({ items: [{ id: { channelId: 'UC8Yu1_yfN5qPh601Y4btsYw' }, snippet: { title: q.replace(/ - Topic$/, '') + ' - Topic' } }] });
    }
    const channelId = url.searchParams.get('channelId');
    // The track is only on the artist's real Topic channel (when the test names one).
    const inChannel = channelId && (!overrides.topicChannelId || channelId === overrides.topicChannelId) ? topic505 : [];
    const source = overrides.search && !channelId ? overrides.search(q) : channelId ? inChannel : q.includes('505') ? search505 : q.includes('Lucky') ? searchLucky : [];
    return json({ items: source.map((v) => ({ id: { videoId: v.id } })) });
  }) as typeof fetch;
  return { fetch, calls };
}

let dir = '';
let file = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'breezr-yt-'));
  file = join(dir, 'youtube.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function service(yt: ReturnType<typeof fakeYouTube>, clock: { now: number }, extra: Partial<Parameters<typeof createVideoService>[0]> = {}) {
  return createVideoService({ fetch: yt.fetch, key: KEY, file, now: () => clock.now, ...extra });
}

describe('video lookup', () => {
  test('key null → unavailable, no fetch', async () => {
    const yt = fakeYouTube();
    const s = createVideoService({ fetch: yt.fetch, key: null, file });
    expect(await s.lookup(qLucky)).toEqual({ status: 'unavailable' });
    expect(yt.calls).toEqual([]);
  });

  test('official found in first search', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    expect(await s.lookup(qLucky)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.length).toBe(2);
    expect(yt.calls[0]).toBe('search:video:Daft Punk Get Lucky');
    expect(s.unitsToday()).toBe(101);
  });

  test('a fan channel named "<artist> Topic" does not hide the real Topic channel', async () => {
    const yt = fakeYouTube({
      search: () => [],
      channels: [{ id: 'UCfan', title: 'Arctic Monkeys Topic' }, { id: 'UCreal', title: 'Arctic Monkeys - Topic' }],
      topicChannelId: 'UCreal',
    });
    const s = service(yt, { now: T0 });
    expect((await s.lookup(q505)).status).toBe('found');
  });

  test('a Topic channel cached before the strict check is looked up again', async () => {
    const clock = { now: T0 };
    writeFileSync(file, JSON.stringify({ tracks: {}, topics: { 'arctic monkeys': { channelId: 'UCfan', fetchedAt: T0, usedAt: T0 } } }));
    const yt = fakeYouTube({ search: () => [], channels: [{ id: 'UCreal', title: 'Arctic Monkeys - Topic' }], topicChannelId: 'UCreal' });
    const s = service(yt, clock);
    await s.load();
    expect((await s.lookup(q505)).status).toBe('found');
    expect(yt.calls.some((c) => c.startsWith('search:channel:'))).toBe(true);
  });

  test('falls back to Topic channel; the channel is looked up once per artist', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    expect(await s.lookup(q505)).toEqual({ status: 'found', videoId: 'qU9mHegkTc4', kind: 'audio' });
    expect(s.unitsToday()).toBe(302);
    expect(yt.calls.filter((c) => c.startsWith('search:channel')).length).toBe(1);
    expect(await s.lookup(qDoIWanna)).toEqual({ status: 'found', videoId: 'pqrUQrAcfo4', kind: 'audio' });
    expect(yt.calls.filter((c) => c.startsWith('search:channel')).length).toBe(1);
    expect(s.unitsToday()).toBe(302 + 201);
  });

  test('cached track costs nothing', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup(qLucky);
    const before = yt.calls.length;
    expect(await s.lookup(qLucky)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.length).toBe(before);
  });

  test('the video\'s shape is found with it, and kept', async () => {
    const yt = fakeYouTube({ videos: (ids) => all.filter((v) => ids.includes(v.id)).map((v) => ({ ...v, ratio: 1 })) });
    const s = service(yt, { now: T0 });
    const square = { status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio', ratio: 1 } as const;
    expect(await s.lookup(qLucky)).toEqual(square);
    expect(await s.lookup(qLucky)).toEqual(square);
    expect(yt.calls.length).toBe(2);
  });

  test('a video cached before shapes were kept: asked once, for one unit, and still played without quota', async () => {
    await service(fakeYouTube(), { now: T0 }).lookup(qLucky);
    const old = JSON.parse(readFileSync(file, 'utf-8'));
    for (const entry of Object.values(old.tracks) as { ratio?: unknown }[]) delete entry.ratio;
    writeFileSync(file, JSON.stringify(old));

    const broke = service(fakeYouTube({ fail: json({}, 500) }), { now: T0 });
    await broke.load();
    expect(await broke.lookup(qLucky, () => false)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });

    const yt = fakeYouTube({ videos: (ids) => all.filter((v) => ids.includes(v.id)).map((v) => ({ ...v, ratio: 1 })) });
    const s = service(yt, { now: T0 });
    await s.load();
    const spentBefore = s.unitsToday();
    expect((await s.lookup(qLucky, () => false) as { ratio?: number }).ratio).toBe(1);
    await s.lookup(qLucky);
    expect(yt.calls).toEqual(['videos::5NV6Rdv1a3I']);
    expect(s.unitsToday() - spentBefore).toBe(1);
  });

  test('30-day refresh: one videos.list on the known id, a new search if it is gone', async () => {
    const clock = { now: T0 };
    let alive = true;
    const yt = fakeYouTube({ videos: (ids) => all.filter((v) => ids.includes(v.id) && (alive || v.id !== '5NV6Rdv1a3I')) });
    const s = service(yt, clock);
    await s.lookup(qLucky);
    clock.now += 31 * DAY;
    const before = yt.calls.length;
    expect(await s.lookup(qLucky)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.slice(before)).toEqual(['videos::5NV6Rdv1a3I']);
    clock.now += 31 * DAY;
    alive = false;
    const again = yt.calls.length;
    expect(await s.lookup(qLucky)).toEqual({ status: 'none' });
    expect(yt.calls.slice(again)[0]).toBe('videos::5NV6Rdv1a3I');
    expect(yt.calls.slice(again).some((c) => c.startsWith('search:video'))).toBe(true);
  });

  test('none retried after 7 days', async () => {
    const clock = { now: T0 };
    const yt = fakeYouTube();
    const s = service(yt, clock);
    const nothing: TrackQuery = { trackId: '9', artist: 'Nobody Known', title: 'Unknown Song', durationSec: 200 };
    expect(await s.lookup(nothing)).toEqual({ status: 'none' });
    const before = yt.calls.length;
    clock.now += 6 * DAY;
    expect(await s.lookup(nothing)).toEqual({ status: 'none' });
    expect(yt.calls.length).toBe(before);
    clock.now += 2 * DAY;
    await s.lookup(nothing);
    expect(yt.calls.length).toBeGreaterThan(before);
  });

  test('unused entries dropped after 30 days on load', async () => {
    const clock = { now: T0 };
    const yt = fakeYouTube();
    await service(yt, clock).lookup(qLucky);
    clock.now += 31 * DAY;
    const fresh = service(yt, clock);
    await fresh.load();
    const before = yt.calls.length;
    await fresh.lookup(qLucky);
    expect(yt.calls.slice(before)[0]).toBe('search:video:Daft Punk Get Lucky');
  });

  test('cache persists: a new service answers from the file without fetching', async () => {
    const clock = { now: T0 };
    const yt = fakeYouTube();
    await service(yt, clock).lookup(qLucky);
    const fresh = service(yt, clock);
    await fresh.load();
    const before = yt.calls.length;
    expect(await fresh.lookup(qLucky)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.length).toBe(before);
    expect(readFileSync(file, 'utf-8')).not.toContain(KEY);
  });

  test('quota guard: no call that would pass the budget; the counter resets at midnight in California', async () => {
    // 07:59 UTC on 2026-11-08 is still 2026-11-07 in California (PST), 08:01 is the next day.
    const clock = { now: Date.UTC(2026, 10, 8, 7, 59) };
    const yt = fakeYouTube();
    const s = service(yt, clock, { dailyBudget: 150, reserve: 0 });
    expect((await s.lookup(qLucky)).status).toBe('found');
    expect(await s.lookup(q505)).toEqual({ status: 'unavailable', dailyLimit: true });
    expect(yt.calls.length).toBe(2);
    clock.now = Date.UTC(2026, 10, 8, 8, 1);
    expect(s.unitsToday()).toBe(0);
    expect((await s.lookup({ ...qLucky, trackId: 'other' })).status).toBe('found');
  });

  test('one search is enough when the official audio is among its results', async () => {
    const yt = fakeYouTube({ search: (q) => (q.includes('505') ? [...search505, ...topic505] : []) });
    const s = service(yt, { now: T0 });
    expect(await s.lookup(q505)).toEqual({ status: 'found', videoId: 'qU9mHegkTc4', kind: 'audio' });
    expect(yt.calls.filter((c) => c.startsWith('search')).length).toBe(1);
  });

  test('the day\'s spending survives a restart', async () => {
    const clock = { now: T0 };
    const s = service(fakeYouTube(), clock, { dailySearches: 3, searchReserve: 0 });
    await s.lookup(qLucky);
    const restarted = service(fakeYouTube(), clock, { dailySearches: 3, searchReserve: 0 });
    await restarted.load();
    expect(restarted.unitsToday()).toBe(101);
    expect(restarted.searchesLeft(false).left).toBe(2);
  });

  test('YouTube\'s cap on searches: no search past it, the owner keeps a share, known tracks still play', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 }, { dailySearches: 2, searchReserve: 1 });
    await s.lookup(qLucky, () => true, true);
    expect(s.searchesLeft(false).left).toBe(0);
    expect(s.searchesLeft(true).left).toBe(1);
    expect(await s.lookup(q505, () => true, false)).toEqual({ status: 'unavailable', dailyLimit: true });
    expect(await s.lookup(qLucky, () => true, false)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('refused for the day by YouTube (429): no search again before its next day, other calls go on', async () => {
    const clock = { now: T0 };
    let refuse = true;
    const yt = fakeYouTube();
    const fetch = (async (input: string | URL, init?: RequestInit) => (refuse && String(input).includes('/search')
      ? json({ error: { code: 429, errors: [{ reason: 'rateLimitExceeded' }] } }, 429) : yt.fetch(input, init))) as typeof globalThis.fetch;
    const s = createVideoService({ fetch, key: KEY, file, now: () => clock.now, log: () => undefined });
    expect(await s.lookup(qLucky)).toEqual({ status: 'unavailable' });
    expect(await s.lookup(q505)).toEqual({ status: 'unavailable', dailyLimit: true });
    expect(s.searchesLeft(true).left).toBe(0);
    refuse = false;
    clock.now += DAY;
    expect((await s.lookup(q505)).status).toBe('found');
  });

  test('YouTube\'s day starts at midnight in California', () => {
    // 2026-12-06 15:00 UTC is 07:00 in California (PST, UTC-8): the next day starts at 08:00 UTC on the 7th.
    expect(new Date(nextQuotaDay(Date.UTC(2026, 11, 6, 15))).toISOString()).toBe('2026-12-07T08:00:00.000Z');
    // Summer (PDT, UTC-7).
    expect(new Date(nextQuotaDay(Date.UTC(2026, 6, 1, 12))).toISOString()).toBe('2026-07-02T07:00:00.000Z');
  });

  test('the same track reported a second longer is not searched again', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup(qLucky);
    const before = yt.calls.length;
    expect(await s.lookup({ ...qLucky, durationSec: qLucky.durationSec + 1 })).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.length).toBe(before);
  });

  test('the single and the album (same recording, same ISRC) share one search', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup({ ...qLucky, isrc: 'USQX91300108' });
    const before = yt.calls.length;
    expect(await s.lookup({ ...qLucky, trackId: '999001', isrc: 'USQX91300108' })).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
    expect(yt.calls.length).toBe(before);
    // Another recording of the song (another ISRC) is searched on its own.
    await s.lookup({ ...qLucky, trackId: '999002', isrc: 'USQX92000001' });
    expect(yt.calls.length).toBeGreaterThan(before);
  });

  test('a track cached before ISRCs were kept learns its own, then its album version matches', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup(qLucky);
    await s.lookup({ ...qLucky, isrc: 'USQX91300108' });
    const before = yt.calls.length;
    await s.lookup({ ...qLucky, trackId: '999004', isrc: 'USQX91300108' });
    expect(yt.calls.length).toBe(before);
  });

  test('a search made to find nothing (wrong length) does not leave the real track without music', async () => {
    // The made-up state's search finds nothing (same id, artist and title, a length 2 s off).
    let nothing = true;
    const yt = fakeYouTube({ search: (q) => (nothing || !q.includes('Lucky') ? [] : searchLucky as YtVideo[]) });
    const s = service(yt, { now: T0 });
    expect(await s.lookup({ ...qLucky, durationSec: qLucky.durationSec + 2, isrc: 'USQX91300108' })).toEqual({ status: 'none' });
    nothing = false;
    expect(await s.lookup({ ...qLucky, isrc: 'USQX91300108' })).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('a real ISRC on a made-up track does not reach the real track\'s answer', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup({ ...qLucky, isrc: 'USQX91300108' });
    const before = yt.calls.length;
    await s.lookup({ trackId: '999003', artist: 'Rick Astley', title: 'Never Gonna Give You Up', durationSec: 248, isrc: 'USQX91300108' });
    expect(yt.calls.length).toBeGreaterThan(before);
  });

  test('concurrent lookups share one search', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    const [a, b] = await Promise.all([s.lookup(qLucky), s.lookup(qLucky)]);
    expect(a).toEqual(b);
    expect(yt.calls.filter((c) => c.startsWith('search')).length).toBe(1);
  });

  test('API error → unavailable, not cached; quotaExceeded stops calls until the next California day', async () => {
    const clock = { now: T0 };
    const quota = json({ error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }, 403);
    const failing = fakeYouTube({ fail: quota });
    const s = service(failing, clock);
    expect(await s.lookup(qLucky)).toEqual({ status: 'unavailable' });
    const before = failing.calls.length;
    expect(await s.lookup(q505)).toEqual({ status: 'unavailable', dailyLimit: true });
    expect(failing.calls.length).toBe(before);
    clock.now += DAY;
    await s.lookup(q505);
    expect(failing.calls.length).toBeGreaterThan(before);
  });

  test('a fake state cannot poison the cache: the answer is tied to artist, title and duration too', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    await s.lookup(qLucky);
    const before = yt.calls.length;
    await s.lookup({ ...qLucky, artist: 'Rick Astley', title: 'Never Gonna Give You Up', durationSec: 213 });
    expect(yt.calls.length).toBeGreaterThan(before);
    expect(await s.lookup(qLucky)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('user uploads (negative ids) are never searched', async () => {
    const yt = fakeYouTube();
    expect(await service(yt, { now: T0 }).lookup({ ...qLucky, trackId: '-123' })).toEqual({ status: 'none' });
    expect(yt.calls).toEqual([]);
  });

  test('a paid search needs mayPay; cached answers do not', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 });
    expect(await s.lookup(qLucky, () => false)).toEqual({ status: 'unavailable' });
    expect(yt.calls).toEqual([]);
    await s.lookup(qLucky, () => true);
    expect(await s.lookup(qLucky, () => false)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('a share of the budget is kept for the owner\'s own links', async () => {
    const yt = fakeYouTube();
    const s = service(yt, { now: T0 }, { dailyBudget: 300, reserve: 250 });
    expect(await s.lookup(qLucky, () => true, false)).toEqual({ status: 'unavailable', dailyLimit: true });
    expect(yt.calls).toEqual([]);
    expect(await s.lookup(qLucky, () => true, true)).toEqual({ status: 'found', videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('key never logged', async () => {
    const logs: string[] = [];
    const s = createVideoService({
      fetch: (async () => { throw new Error(`connect failed for https://www.googleapis.com/youtube/v3/search?key=${KEY}`); }) as unknown as typeof fetch,
      key: KEY, file, now: () => T0, log: (m) => logs.push(m),
    });
    expect(await s.lookup(qLucky)).toEqual({ status: 'unavailable' });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain(KEY);
  });
});
