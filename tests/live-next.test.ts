import { describe, expect, test } from 'bun:test';
import { currentState, deezerUrl, positionAt, validateLiveState, type LiveState, type LiveTrack } from '../src/shared/live';

const track = (id: string, duration = 200_000): LiveTrack => ({
  id, title: `Song ${id}`, artists: 'Artist', album: 'Album', cover: 'https://e-cdns-images.dzcdn.net/images/cover/a/256x256.jpg', duration,
});
const state: LiveState = { track: track('1'), next: track('2'), playing: true, position: 190_000, at: 5_000 };
const RECEIVED = 1_000_000;

describe('the announced next track', () => {
  test('travels with the state, and is checked like the current one', () => {
    expect(validateLiveState(state)).toEqual(state);
    expect(validateLiveState({ ...state, next: { ...track('2'), cover: 'https://evil.example/a.jpg' } })).toBeNull();
    expect(validateLiveState({ ...state, next: { ...track('2'), extra: 1 } })).toBeNull();
  });

  test('starts by itself when the current one ends, at the right position', () => {
    expect(currentState(state, RECEIVED + 9_999, RECEIVED).state.track.id).toBe('1');
    const after = currentState(state, RECEIVED + 13_000, RECEIVED);
    expect(after.state.track.id).toBe('2');
    expect(after.state.next).toBeUndefined();
    expect(positionAt(after.state, RECEIVED + 13_000, after.receivedAt)).toBe(3_000);
  });

  test('never while paused, without a next track, or on a live radio', () => {
    const late = RECEIVED + 60_000;
    expect(currentState({ ...state, playing: false }, late, RECEIVED).state.track.id).toBe('1');
    expect(currentState({ ...state, next: undefined }, late, RECEIVED).state.track.id).toBe('1');
    expect(currentState({ ...state, track: track('1', 0) }, late, RECEIVED).state.track.id).toBe('1');
  });
});

describe('link to Deezer', () => {
  test('songs and podcast episodes; not radios nor the owner\'s own files', () => {
    expect(deezerUrl(track('1008422362'))).toBe('https://www.deezer.com/track/1008422362');
    expect(deezerUrl({ ...track('7'), cover: 'https://e-cdns-images.dzcdn.net/images/talk/a/256x256.jpg' })).toBe('https://www.deezer.com/episode/7');
    expect(deezerUrl(track('7', 0))).toBeNull();
    expect(deezerUrl(track('-7'))).toBeNull();
    expect(deezerUrl({ ...track('7'), cover: 'https://e-cdns-images.dzcdn.net/images/misc/a/256x256.jpg' })).toBeNull();
  });
});
