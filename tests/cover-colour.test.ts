import { describe, expect, test } from 'bun:test';
import { createCoverTracker, thumbnailUrl } from '../src/main/cover-colour';
import type { Rgb } from '../src/shared/cover-palette';

/** A 1-pixel BGRA bitmap of the given colour. */
const pixel = ([r, g, b]: Rgb) => new Uint8Array([b, g, r, 255]);
const COLOURS: Record<string, Rgb> = { a: [200, 0, 0], b: [0, 200, 0], c: [0, 0, 200] };

function setup(opts: { wanted?: () => boolean; cacheSize?: number; manual?: boolean } = {}) {
  const fetched: string[] = [];
  const reported: (Rgb | null)[] = [];
  const pending = new Map<string, { resolve: (v: Uint8Array) => void; reject: (e: unknown) => void }>();
  const tracker = createCoverTracker({
    fetchBitmap: (url) => {
      fetched.push(url);
      if (opts.manual) return new Promise((resolve, reject) => pending.set(url, { resolve, reject }));
      if (url === 'broken') return Promise.reject(new Error('404'));
      return Promise.resolve(pixel(COLOURS[url]));
    },
    onColour: (rgb) => reported.push(rgb),
    wanted: opts.wanted ?? (() => true),
    cacheSize: opts.cacheSize,
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { tracker, fetched, reported, pending, settle };
}

describe('cover tracker', () => {
  test('the same URL twice fetches once and reports once', async () => {
    const { tracker, fetched, reported, settle } = setup();
    tracker.track('a');
    await settle();
    tracker.track('a');
    await settle();
    expect(fetched).toEqual(['a']);
    expect(reported).toEqual([COLOURS.a]);
  });

  test('a URL seen before is served from the cache', async () => {
    const { tracker, fetched, reported, settle } = setup();
    for (const url of ['a', 'b', 'a']) {
      tracker.track(url);
      await settle();
    }
    expect(fetched).toEqual(['a', 'b']);
    expect(reported).toEqual([COLOURS.a, COLOURS.b, COLOURS.a]);
  });

  test('a slow fetch for an old track is dropped', async () => {
    const { tracker, reported, pending, settle } = setup({ manual: true });
    tracker.track('a');
    tracker.track('b');
    pending.get('b')!.resolve(pixel(COLOURS.b));
    await settle();
    pending.get('a')!.resolve(pixel(COLOURS.a));
    await settle();
    expect(reported).toEqual([COLOURS.b]);
  });

  test('a failed fetch reports null', async () => {
    const { tracker, reported, settle } = setup();
    tracker.track('a');
    await settle();
    tracker.track('broken');
    await settle();
    expect(reported).toEqual([COLOURS.a, null]);
  });

  test('no track reports null once', async () => {
    const { tracker, reported, settle } = setup();
    tracker.track('a');
    await settle();
    tracker.track(null);
    tracker.track(null);
    await settle();
    expect(reported).toEqual([COLOURS.a, null]);
  });

  test('not wanted: no fetch', async () => {
    let wanted = false;
    const { tracker, fetched, reported, settle } = setup({ wanted: () => wanted });
    tracker.track('a');
    await settle();
    expect(fetched).toEqual([]);
    wanted = true;
    tracker.track('a');
    await settle();
    expect(fetched).toEqual(['a']);
    expect(reported).toEqual([COLOURS.a]);
  });

  test('the cache keeps the most recent URLs only', async () => {
    const { tracker, fetched, settle } = setup({ cacheSize: 2 });
    for (const url of ['a', 'b', 'c', 'a']) {
      tracker.track(url);
      await settle();
    }
    expect(fetched).toEqual(['a', 'b', 'c', 'a']);
  });
});

describe('thumbnailUrl', () => {
  test('asks Deezer\'s CDN for a 64 px cover', () => {
    expect(thumbnailUrl('https://e-cdns-images.dzcdn.net/images/cover/abc/256x256-000000-80-0-0.jpg'))
      .toBe('https://e-cdns-images.dzcdn.net/images/cover/abc/64x64-000000-80-0-0.jpg');
  });
});
