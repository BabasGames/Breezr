import { describe, expect, test } from 'bun:test';
import { deezerLyrics, pickVersions, replaceLyrics, trackIdOf, validateAltTrack, wantedLyrics } from '../src/shared/alt-lyrics';

const record = (id: number, syncedLyrics: string | null, duration = 200) => ({ id, duration, syncedLyrics });

describe('pickVersions', () => {
  test('keeps synced versions of the right length', () => {
    const versions = pickVersions([record(1, '[00:01.00]One'), record(2, null), record(3, '[00:01.00]Live', 260), record(4, '[00:02.00]Uno', 202)], 200);
    expect(versions).toEqual([{ id: 1, lines: [{ t: 1000, text: 'One' }] }, { id: 4, lines: [{ t: 2000, text: 'Uno' }] }]);
  });

  test('shows the same lyrics once, whatever the case and the punctuation', () => {
    expect(pickVersions([record(1, '[00:01.00]Hello, you'), record(2, '[00:01.10]hello you'), record(3, '[00:01.00]Bonjour')], 200).map((v) => v.id)).toEqual([1, 3]);
  });

  test('keeps lyrics in scripts without letters of ours', () => {
    expect(pickVersions([record(1, '[00:01.00]こんにちは'), record(2, '[00:01.00]さようなら')], 200).map((v) => v.id)).toEqual([1, 2]);
  });

  test('at most five', () => {
    expect(pickVersions(Array.from({ length: 9 }, (_, i) => record(i + 1, `[00:01.00]Line ${i}`)), 200)).toHaveLength(5);
  });

  test('ignores what is not a list of records', () => {
    expect(pickVersions(null, 200)).toEqual([]);
    expect(pickVersions([null, 3, { id: 'x' }, { id: 1, duration: 200, syncedLyrics: 'no stamp' }], 200)).toEqual([]);
  });
});

const payload = (lyrics: unknown) => ({ data: { track: { id: '42', lyrics, __typename: 'Track' } }, extensions: {} });
const deezer = { id: '9', text: 'c lot of', synchronizedWordByWordLines: [{}], synchronizedLines: [{}], licence: 'l', copyright: 'c', writers: 'w', __typename: 'Lyrics' };
const version = { id: 7, lines: [{ t: 0, text: '' }, { t: 1500, text: 'A lot of' }, { t: 4000, text: 'audacity' }, { t: 6000, text: '' }] };

describe('replaceLyrics', () => {
  test('puts the version in the shape Deezer reads', () => {
    const { data } = replaceLyrics(payload(deezer), version, { durationMs: 200_000, credit: 'Lyrics: LRCLIB' }) as { data: { track: { id: string; lyrics: Record<string, unknown> } } };
    expect(data.track.id).toBe('42');
    expect(data.track.lyrics).toEqual({
      id: '9', text: 'A lot of\naudacity', synchronizedWordByWordLines: null, licence: 'Lyrics: LRCLIB', copyright: null, writers: null, __typename: 'Lyrics',
      synchronizedLines: [
        { lrcTimestamp: '[00:01.50]', line: 'A lot of', lineTranslated: null, milliseconds: 1500, duration: 2500, __typename: 'LyricsSynchronizedLine' },
        { lrcTimestamp: '[00:04.00]', line: 'audacity', lineTranslated: null, milliseconds: 4000, duration: 2000, __typename: 'LyricsSynchronizedLine' },
      ],
    });
  });

  test('the last line runs to the end of the track', () => {
    const out = replaceLyrics(payload(null), { id: 7, lines: [{ t: 190_000, text: 'End' }] }, { durationMs: 200_000, credit: '' }) as { data: { track: { lyrics: { id: string; synchronizedLines: { duration: number; lrcTimestamp: string }[] } } } };
    expect(out.data.track.lyrics.synchronizedLines[0]).toMatchObject({ duration: 10_000, lrcTimestamp: '[03:10.00]' });
    expect(out.data.track.lyrics.id).toBe('breezr-7');
  });

  test('leaves an answer it does not know alone', () => {
    expect(replaceLyrics({ data: null }, version, { durationMs: 1, credit: '' })).toBeNull();
    expect(replaceLyrics('x', version, { durationMs: 1, credit: '' })).toBeNull();
  });
});

describe('deezerLyrics', () => {
  test('synced, plain or none', () => {
    expect(deezerLyrics(payload(deezer))).toBe('synced');
    expect(deezerLyrics(payload({ ...deezer, synchronizedLines: null }))).toBe('synced');
    expect(deezerLyrics(payload({ ...deezer, synchronizedLines: null, synchronizedWordByWordLines: null }))).toBe('plain');
    expect(deezerLyrics(payload(null))).toBe('none');
    expect(deezerLyrics(payload({ id: '9', text: '', synchronizedLines: [], synchronizedWordByWordLines: null }))).toBe('none');
  });

  test('an unknown answer counts as synced: nothing gets replaced', () => {
    expect(deezerLyrics({ errors: [] })).toBe('synced');
  });
});

describe('wantedLyrics', () => {
  test('Deezer first, LRCLIB when it has nothing or nothing synced', () => {
    expect(wantedLyrics({ choice: null, deezer: 'synced' })).toBe('deezer');
    expect(wantedLyrics({ choice: null, deezer: 'plain' })).toBe('any');
    expect(wantedLyrics({ choice: null, deezer: 'none' })).toBe('any');
  });

  test('the choice made for the track wins', () => {
    expect(wantedLyrics({ choice: 7, deezer: 'synced' })).toBe(7);
    expect(wantedLyrics({ choice: 'deezer', deezer: 'plain' })).toBe('deezer');
    expect(wantedLyrics({ choice: 'deezer', deezer: 'none' })).toBe('any');
  });
});

describe('trackIdOf', () => {
  test('reads only the lyrics query', () => {
    expect(trackIdOf(JSON.stringify({ operationName: 'GetLyrics', variables: { trackId: '42' } }))).toBe('42');
    expect(trackIdOf(JSON.stringify({ operationName: 'Other', variables: { trackId: '42' } }))).toBeNull();
    expect(trackIdOf('GetLyrics {')).toBeNull();
    expect(trackIdOf(undefined)).toBeNull();
  });
});

describe('validateAltTrack', () => {
  const track = { id: '42', title: 'T', artist: 'A', album: '', durationSec: 200 };
  test('keeps a track', () => { expect(validateAltTrack(track)).toEqual(track); });
  test('refuses the rest', () => {
    for (const bad of [null, { ...track, id: 'x' }, { ...track, title: '' }, { ...track, durationSec: 0 }, { ...track, artist: 'a'.repeat(301) }]) expect(validateAltTrack(bad)).toBeNull();
  });
});
