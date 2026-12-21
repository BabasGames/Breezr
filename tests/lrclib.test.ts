import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createLrclib } from '../src/main/lrclib';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'breezr-lrclib-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const track = { id: '42', title: 'Song', artist: 'Band', album: 'Album', durationSec: 200 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function setup(answer: (url: URL) => Response | Promise<Response>) {
  const calls: URL[] = [];
  const fetch = (async (input: URL | string) => { const url = new URL(String(input)); calls.push(url); return answer(url); }) as typeof globalThis.fetch;
  return { calls, file: join(dir, 'choices.json'), make: () => createLrclib({ fetch, file: join(dir, 'choices.json'), timeoutMs: 50, log: () => undefined }) };
}
const both = (url: URL) => (url.pathname === '/api/get' ? json({ id: 2, duration: 200, syncedLyrics: '[00:01.00]Exact' })
  : json([{ id: 1, duration: 201, syncedLyrics: '[00:01.00]Other' }, { id: 2, duration: 200, syncedLyrics: '[00:01.00]Exact' }]));

describe('versions', () => {
  test('the exact match first, then the search', async () => {
    const { make, calls } = setup(both);
    expect((await make().versions(track))?.map((v) => v.id)).toEqual([2, 1]);
    expect(calls.map((u) => u.pathname).sort()).toEqual(['/api/get', '/api/search']);
    expect(Object.fromEntries(calls.find((u) => u.pathname === '/api/get')!.searchParams)).toEqual({ artist_name: 'Band', track_name: 'Song', album_name: 'Album', duration: '200' });
  });

  test('asked once per track, even at the same time', async () => {
    const { make, calls } = setup(both);
    const lib = make();
    await Promise.all([lib.versions(track), lib.versions(track)]);
    await lib.versions(track);
    expect(calls).toHaveLength(2);
  });

  test('no exact match is fine', async () => {
    const { make } = setup((url) => (url.pathname === '/api/get' ? json({}, 404) : both(url)));
    expect((await make().versions(track))?.map((v) => v.id)).toEqual([1, 2]);
  });

  test('a failure gives null and is tried again', async () => {
    let down = true;
    const { make } = setup((url) => (down ? json({}, 503) : both(url)));
    const lib = make();
    expect(await lib.versions(track)).toBeNull();
    down = false;
    expect(await lib.versions(track)).toHaveLength(2);
  });

  test('one of the two answering is enough', async () => {
    const { make } = setup((url) => (url.pathname === '/api/get' ? json({}, 500) : both(url)));
    expect(await make().versions(track)).toHaveLength(2);
  });

  test('never waits for ever', async () => {
    const { make } = setup(() => new Promise(() => undefined));
    expect(await make().versions(track)).toBeNull();
  });

  test('the chosen version stays in the list when the search no longer gives it', async () => {
    const { make } = setup((url) => (url.pathname === '/api/get/77' ? json({ id: 77, duration: 200, syncedLyrics: '[00:01.00]Mine' }) : both(url)));
    const lib = make();
    lib.choose('42', 77);
    expect((await lib.versions(track))?.map((v) => v.id)).toEqual([2, 1, 77]);
  });
});

describe('choices', () => {
  test('are kept, as numbers only', () => {
    const { make, file } = setup(both);
    const lib = make();
    lib.choose('42', 7);
    lib.choose('43', 'deezer');
    expect(make().choice('42')).toBe(7);
    expect(make().choice('43')).toBe('deezer');
    expect(make().choice('44')).toBeNull();
    expect(JSON.parse(readFileSync(file, 'utf-8'))).toEqual({ choices: [['42', 7], ['43', 'deezer']] });
  });

  test('refuses anything else', () => {
    const { make, file } = setup(both);
    const lib = make();
    lib.choose('x', 7);
    lib.choose('42', 'words' as never);
    lib.choose('42', -1);
    expect(existsSync(file)).toBe(false);
  });

  test('a broken file starts afresh', () => {
    const { make, file } = setup(both);
    writeFileSync(file, '{"choices":[["42","x"],3,["43",5]]}');
    expect(make().choice('42')).toBeNull();
    expect(make().choice('43')).toBe(5);
    writeFileSync(file, 'nope');
    expect(make().choice('43')).toBeNull();
  });

  test('keeps the most recent ones', () => {
    const { make } = setup(both);
    const lib = make();
    for (let i = 1; i <= 2001; i++) lib.choose(String(i), 7);
    expect(lib.choice('1')).toBeNull();
    expect(lib.choice('2001')).toBe(7);
  });
});
