import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createLiveLink } from '../src/main/live-link';
import type { LiveState } from '../src/shared/live';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const state = (patch: Partial<LiveState> = {}, title = 'Get Lucky'): LiveState => ({
  track: { id: '1', title, artists: 'Daft Punk', album: 'RAM', cover: 'https://e-cdns-images.dzcdn.net/a.jpg', duration: 248000 },
  playing: true, position: 10000, at: Date.now(), ...patch,
});

function fakeFetch(fail = false) {
  const calls: { method: string; url: string; auth: string | null; body: LiveState | null }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({
      method: init?.method ?? 'GET', url: String(input), auth: headers.get('authorization'),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    if (fail) throw new Error('offline');
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return { fn, calls };
}

describe('live link', () => {
  let dir = '';
  const links: { stop(): void }[] = [];
  const make = (fetchImpl: typeof fetch, opts: { heartbeatMs?: number } = {}) => {
    const link = createLiveLink({ file: join(dir, 'live-link.json'), fetch: fetchImpl, debounceMs: 20, heartbeatMs: opts.heartbeatMs ?? 60_000, log: () => undefined });
    links.push(link);
    return link;
  };
  const setup = () => { dir = mkdtempSync(join(tmpdir(), 'breezr-live-')); };
  afterEach(() => {
    links.splice(0).forEach((l) => l.stop());
    rmSync(dir, { recursive: true, force: true });
  });

  test('no link until enabled; enabling creates a private file and a stable URL', async () => {
    setup();
    const link = make(fakeFetch().fn);
    expect(link.url()).toBeNull();
    const url = await link.enable();
    expect(url).toMatch(/^https:\/\/breezr\.babas\.app\/l\/[0-9A-Za-z]{10}$/);
    expect(statSync(join(dir, 'live-link.json')).mode & 0o777).toBe(0o600);
    expect(await link.enable()).toBe(url);
    expect(make(fakeFetch().fn).url()).toBe(url);
  });

  test('announcing the next track is news, even when nothing else changed', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    await link.enable();
    link.publish(state());
    await wait(60);
    link.publish(state({ next: { ...state().track, id: '2' } }));
    await wait(60);
    expect(calls.map((c) => c.body?.next?.id)).toEqual([undefined, '2']);
  });

  test('the music left for today comes with the viewer count', async () => {
    setup();
    // Like the server, a request waiting for a change (?since=) is held: here, never answered.
    const fetchImpl = (async (input: string | URL | Request) => (new URL(String(input)).searchParams.has('since') ? new Promise<Response>(() => undefined)
      : new Response(JSON.stringify({ viewers: 2, music: { left: 37, resetAt: 99 } }), { status: 200 }))) as typeof fetch;
    const link = make(fetchImpl);
    expect(link.music()).toBeNull();
    await link.enable();
    expect(await link.viewers()).toBe(2);
    expect(link.music()).toEqual({ left: 37, resetAt: 99 });
  });

  /** A server whose answer carries a no-music note; waiting requests (?since=) are recorded and never answered. */
  const noteServer = (note: { trackId: string; state: string }) => {
    const held: URL[] = [];
    const fn = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith('/viewers')) return new Response(null, { status: 204 });
      if (url.searchParams.has('since')) {
        held.push(url);
        return new Promise<Response>(() => undefined);
      }
      return new Response(JSON.stringify({ viewers: 1, video: note }), { status: 200 });
    }) as typeof fetch;
    return { fn, held };
  };

  test('a note for the playing track is exposed', async () => {
    setup();
    const link = make(noteServer({ trackId: '1', state: 'none' }).fn);
    await link.enable();
    link.publish(state());
    await link.viewers();
    expect(link.videoNote()).toBe('none');
  });

  test('a note for another track is hidden', async () => {
    setup();
    const link = make(noteServer({ trackId: '1', state: 'limit' }).fn);
    await link.enable();
    link.publish(state({ track: { ...state().track, id: '2' } }));
    await link.viewers();
    expect(link.videoNote()).toBeNull();
  });

  test('the held request sends the note it knows', async () => {
    setup();
    const { fn, held } = noteServer({ trackId: '1', state: 'none' });
    const link = make(fn);
    await link.enable();
    link.publish(state());
    await link.viewers();
    await wait(10);
    expect(held[0]?.searchParams.get('video')).toBe('1:none');
  });

  test('a server that answers at once without news is not asked again and again', async () => {
    setup();
    let asked = 0;
    const fetchImpl = (async () => { asked++; return new Response(JSON.stringify({ viewers: 1 }), { status: 200 }); }) as unknown as typeof fetch;
    const link = make(fetchImpl);
    await link.enable();
    await link.viewers();
    await wait(200);
    expect(asked).toBeLessThanOrEqual(3);
  });

  test('nothing is sent while disabled', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    make(fn).publish(state());
    await wait(60);
    expect(calls.length).toBe(0);
  });

  test('bursts are debounced into one authenticated PUT; an unchanged state is not resent', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    await link.enable();
    link.publish(state({ position: 1000 }));
    link.publish(state({ position: 2000 }));
    await wait(60);
    expect(calls.length).toBe(1);
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].auth).toMatch(/^Bearer [A-Za-z0-9_-]{43}$/);
    expect(calls[0].url).toBe(`${link.url()!.replace('/l/', '/api/live/')}`);
    link.publish(state({ position: 2000 + 60 }));
    await wait(60);
    expect(calls.length).toBe(1);
    link.publish(state({ playing: false }));
    await wait(60);
    expect(calls.length).toBe(2);
  });

  test('the position sent is brought up to the moment of sending', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    await link.enable();
    const before = Date.now();
    link.publish(state({ position: 10000, at: before - 5000 }));
    await wait(60);
    expect(calls[0].body!.position).toBeGreaterThanOrEqual(15000);
    expect(calls[0].body!.at).toBeGreaterThanOrEqual(before);
  });

  test('enabling sends the track already playing right away', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    link.publish(state());
    await link.enable();
    await wait(60);
    expect(calls.filter((c) => c.method === 'PUT').length).toBe(1);
  });

  test('a heartbeat keeps a playing link alive', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn, { heartbeatMs: 80 });
    await link.enable();
    link.publish(state());
    await wait(250);
    expect(calls.length).toBeGreaterThanOrEqual(2);
  });

  test('network errors never throw, and the next change is sent', async () => {
    setup();
    let failing = true;
    const calls: string[] = [];
    const fn = (async (_input: string | URL | Request, init?: RequestInit) => {
      calls.push(init?.method ?? 'GET');
      if (failing) throw new Error('offline');
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const link = make(fn);
    await link.enable();
    link.publish(state());
    await wait(60);
    failing = false;
    link.publish(state({}, 'Next'));
    await wait(60);
    expect(calls).toEqual(['PUT', 'PUT']);
  });

  test('disabling deletes the link; if offline, the delete is retried later', async () => {
    setup();
    const ok = fakeFetch();
    const link = make(ok.fn);
    const url = (await link.enable()).split('/').pop();
    await link.disable();
    expect(ok.calls.at(-1)!.method).toBe('DELETE');
    expect(ok.calls.at(-1)!.url.endsWith(`/api/live/${url}`)).toBe(true);
    expect(link.url()).toBeNull();

    const offline = make(fakeFetch(true).fn);
    await offline.enable();
    await offline.disable();
    expect(JSON.parse(readFileSync(join(dir, 'live-link.json'), 'utf-8')).pendingDelete.length).toBe(1);
    const back = fakeFetch();
    await make(back.fn).retryPendingDelete();
    expect(back.calls.map((c) => c.method)).toEqual(['DELETE']);
    expect(JSON.parse(readFileSync(join(dir, 'live-link.json'), 'utf-8')).pendingDelete ?? []).toEqual([]);
  });

  test('a new link replaces the old one, which is deleted', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    const first = await link.enable();
    const second = await link.renew();
    expect(second).not.toBe(first);
    expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith(first.split('/').pop()!))).toBe(true);
  });

  test('turning the link off waits for a send in progress, so the delete always lands last', async () => {
    setup();
    const events: string[] = [];
    const fn = (async (_input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      events.push(`${method} start`);
      if (method === 'PUT') await wait(100);
      events.push(`${method} end`);
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const link = make(fn);
    await link.enable();
    link.publish(state());
    await wait(40);
    await link.disable();
    expect(events).toEqual(['PUT start', 'PUT end', 'DELETE start', 'DELETE end']);
  });

  test('quitting Breezr tells the page the music stopped', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    await link.enable();
    link.publish(state({ playing: true, position: 30_000 }));
    await wait(60);
    await link.goOffline();
    const last = calls.at(-1)!;
    expect(last.method).toBe('PUT');
    expect(last.body?.playing).toBe(false);
    expect(last.body?.track.title).toBe('Get Lucky');
    // Already paused: nothing more to say.
    const count = calls.length;
    await link.goOffline();
    expect(calls.length).toBe(count);
  });

  test('quitting never waits long on a dead network', async () => {
    setup();
    const hanging = (async (_: unknown, init?: RequestInit) => {
      if (init?.method !== 'PUT' || !String(init.body).includes('"playing":false')) return new Response(null, { status: 204 });
      return new Promise<Response>(() => undefined);
    }) as unknown as typeof fetch;
    const link = make(hanging);
    await link.enable();
    link.publish(state({ playing: true }));
    await wait(60);
    const started = Date.now();
    await link.goOffline(300);
    expect(Date.now() - started).toBeLessThan(600);
  });

  test('quitting with the link off sends nothing', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    link.publish(state({ playing: true }));
    await link.goOffline();
    expect(calls).toEqual([]);
  });

  test('viewer count: read with the key, then kept up to date by one waiting request', async () => {
    setup();
    const calls: string[] = [];
    // The server answers a request carrying ?since= only when the count changes: released by hand here.
    const waiting: ((count: number) => void)[] = [];
    const fn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push(`${url.pathname.split('/').pop()}${url.search} ${new Headers(init?.headers).get('authorization') ? 'auth' : 'anon'}`);
      if (url.searchParams.has('since')) {
        const count = await new Promise<number>((r) => waiting.push(r));
        return new Response(JSON.stringify({ viewers: count }), { status: 200 });
      }
      return new Response(JSON.stringify({ viewers: 3 }), { status: 200 });
    }) as typeof fetch;
    let now = 1000;
    const link = createLiveLink({ file: join(dir, 'live-link.json'), fetch: fn, now: () => now, log: () => undefined });
    links.push(link);
    expect(await link.viewers()).toBeNull();
    expect(calls).toEqual([]);
    await link.enable();
    expect(await link.viewers()).toBe(3);
    await wait(10);
    expect(calls).toEqual(['viewers auth', 'viewers?since=3&video= auth']);
    // A new page opens: the waiting request answers, and the next read has it without asking again.
    waiting.shift()!(4);
    await wait(10);
    expect(await link.viewers()).toBe(4);
    expect(calls.at(-1)).toBe('viewers?since=4&video= auth');
    // Nobody asked for a while (lyrics view closed): the watch stops after its current request.
    now += 16_000;
    waiting.shift()!(4);
    await wait(10);
    expect(calls.length).toBe(3);
  });

  test('viewer count: null when the server cannot be reached', async () => {
    setup();
    const fn = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    const link = createLiveLink({ file: join(dir, 'live-link.json'), fetch: fn, now: () => 1000, log: () => undefined });
    links.push(link);
    await link.enable().catch(() => undefined);
    expect(await link.viewers()).toBeNull();
  });

  test('turning the page viewer count on or off is sent at once, even if the track did not change', async () => {
    setup();
    const { fn, calls } = fakeFetch();
    const link = make(fn);
    await link.enable();
    link.publish(state());
    await wait(60);
    link.publish({ ...state(), showViewers: true });
    await wait(60);
    expect(calls.filter((c) => c.method === 'PUT').length).toBe(2);
    expect(calls.at(-1)!.body!.showViewers).toBe(true);
  });
});

