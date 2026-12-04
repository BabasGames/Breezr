import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { activityButtons } from '../src/main/rpc/activity-buttons';
import { buildLiveState } from '../src/main/live-link';

describe('Discord buttons', () => {
  test('one button, to the live link (the title and cover already open Deezer)', () => {
    expect(activityButtons('https://breezr.babas.app/l/x')).toEqual([{ label: 'Listen with me', url: 'https://breezr.babas.app/l/x' }]);
  });
  test('none without a live link', () => expect(activityButtons(undefined)).toBeUndefined());
  test('no translated Discord label is left in the locales', () => {
    const dir = join(import.meta.dir, '..', 'src', 'locales');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      expect({ file, has: 'discord.lyricsButton' in JSON.parse(readFileSync(join(dir, file), 'utf-8')) }).toEqual({ file, has: false });
    }
  });
});

describe('buildLiveState', () => {
  const result = {
    trackId: '67238735', isrc: 'USQX91300108', trackName: 'Get Lucky', artists: 'Daft Punk', albumName: 'RAM',
    coverUrl: 'https://e-cdns-images.dzcdn.net/images/cover/abc/256x256-000000-80-0-0.jpg',
    songTime: 367000, timeLeft: 300000, playing: true, isLivestreamRadio: false,
  };
  test('position and duration from the player', () => {
    expect(buildLiveState(result, 1000)).toEqual({
      track: { id: '67238735', isrc: 'USQX91300108', title: 'Get Lucky', artists: 'Daft Punk', album: 'RAM', cover: result.coverUrl, duration: 367000 },
      playing: true, position: 67000, at: 1000,
    });
  });
  test('a live radio has no duration', () => {
    expect(buildLiveState({ ...result, isLivestreamRadio: true, songTime: 0, timeLeft: -5000 }, 1000)?.track.duration).toBe(0);
  });
  const next = {
    id: '1592550801', title: 'Swing Lynn', artists: 'Harmless', album: "I'm Sure", duration: 321000,
    cover: 'https://e-cdns-images.dzcdn.net/images/cover/def/256x256-000000-80-0-0.jpg',
  };
  test('the next track is announced in the last 30 seconds only', () => {
    expect(buildLiveState({ ...result, next, timeLeft: 31000 }, 1000)?.next).toBeUndefined();
    expect(buildLiveState({ ...result, next, timeLeft: 30000 }, 1000)?.next).toEqual(next);
  });
  test('repeating one track: Deezer names the same track as next, nothing to announce', () => {
    expect(buildLiveState({ ...result, next: { ...next, id: result.trackId }, timeLeft: 5000 }, 1000)?.next).toBeUndefined();
  });
  test('an invalid next track is dropped rather than losing the whole state', () => {
    const state = buildLiveState({ ...result, next: { ...next, cover: '' }, timeLeft: 5000 }, 1000);
    expect(state?.track.id).toBe('67238735');
    expect(state?.next).toBeUndefined();
  });
  test('a live radio announces nothing', () => {
    expect(buildLiveState({ ...result, next, isLivestreamRadio: true, songTime: 0, timeLeft: -5000 }, 1000)?.next).toBeUndefined();
  });
  test('nothing to publish without a cover', () => expect(buildLiveState({ ...result, coverUrl: '' }, 1000)).toBeNull());
  test('long titles are shortened rather than dropping the track', () => {
    const long = buildLiveState({ ...result, trackName: '🎵'.repeat(200), artists: 'a'.repeat(400) }, 1000);
    expect(long).not.toBeNull();
    expect(long!.track.title.length).toBeLessThanOrEqual(300);
    expect(long!.track.artists.length).toBe(300);
    expect(long!.track.title.endsWith('\ud83c')).toBe(false);
  });
  test('user-uploaded tracks (negative ids) are published too', () => {
    expect(buildLiveState({ ...result, trackId: '-123456' }, 1000)?.track.id).toBe('-123456');
  });
  test('an invalid ISRC is dropped rather than losing the whole state', () => {
    expect(buildLiveState({ ...result, isrc: 'nope' }, 1000)?.track.isrc).toBeUndefined();
  });
});
