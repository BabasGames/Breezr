import { describe, expect, test } from 'bun:test';
import { readVolume, saveVolume } from '../web/src/volume';

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
};

describe('saved volume', () => {
  test('nothing saved: null, YouTube keeps its own level', () => {
    expect(readVolume(memory())).toBeNull();
    expect(readVolume(null)).toBeNull();
  });

  test('a saved level comes back, kept between 0 and 100', () => {
    const s = memory();
    saveVolume(s, 40);
    expect(readVolume(s)).toBe(40);
    s.setItem('breezr-volume', '250');
    expect(readVolume(s)).toBe(100);
    s.setItem('breezr-volume', 'loud');
    expect(readVolume(s)).toBeNull();
  });

  test('blocked storage (private mode) is not an error', () => {
    const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    expect(readVolume(blocked)).toBeNull();
    expect(() => saveVolume(blocked, 50)).not.toThrow();
  });
});
