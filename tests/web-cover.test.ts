import { describe, expect, test } from 'bun:test';
import { largeCover, pushOut, slideFrom } from '../web/src/cover';

const box = (left: number, width: number) => ({ left, right: left + width, width });

describe('cover change', () => {
  test('the new cover comes from the edge of the lyrics', () => {
    expect(slideFrom(box(100, 460), box(1000, 675), false)).toBe(440);
  });
  test('never from so close that the move would not show', () => {
    expect(slideFrom(box(195, 460), box(700, 675), false)).toBeCloseTo(322);
  });
  test('right-to-left page: lyrics on the left, mirrored', () => {
    expect(slideFrom(box(1200, 460), box(100, 675), true)).toBe(-425);
  });
  test('phone: the lyrics are below', () => {
    expect(slideFrom(box(86, 200), box(24, 342), false)).toBeCloseTo(140);
    expect(slideFrom(box(86, 200), box(24, 342), true)).toBeCloseTo(-140);
  });
  test('the old cover leaves the screen completely', () => {
    expect(195 + 460 + pushOut(box(195, 460), 1700, false)).toBeLessThan(0);
    expect(1200 + pushOut(box(1200, 460), 1700, true)).toBeGreaterThan(1700);
  });
  test('large version of a Deezer cover', () => {
    expect(largeCover('https://e-cdns-images.dzcdn.net/images/cover/abc/256x256-000000-80-0-0.jpg'))
      .toBe('https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg');
    expect(largeCover('https://e-cdns-images.dzcdn.net/a.jpg')).toBe('https://e-cdns-images.dzcdn.net/a.jpg');
  });
});
