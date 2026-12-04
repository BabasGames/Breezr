import { describe, expect, test } from 'bun:test';
import { largeCover, slideFrom } from '../web/src/cover';

const box = (left: number, width: number) => ({ left, right: left + width, width });

describe('cover change', () => {
  test('the new cover comes from the edge of the lyrics', () => {
    expect(slideFrom(box(195, 460), box(865, 675), false)).toBe(210);
  });
  test('right-to-left page: lyrics on the left, mirrored', () => {
    expect(slideFrom(box(1000, 460), box(100, 675), true)).toBe(-225);
  });
  test('phone: lyrics are below, the cover comes from half its width away', () => {
    expect(slideFrom(box(86, 218), box(24, 342), false)).toBe(109);
    expect(slideFrom(box(86, 218), box(24, 342), true)).toBe(-109);
  });
  test('large version of a Deezer cover', () => {
    expect(largeCover('https://e-cdns-images.dzcdn.net/images/cover/abc/256x256-000000-80-0-0.jpg'))
      .toBe('https://e-cdns-images.dzcdn.net/images/cover/abc/1000x1000-000000-80-0-0.jpg');
    expect(largeCover('https://e-cdns-images.dzcdn.net/a.jpg')).toBe('https://e-cdns-images.dzcdn.net/a.jpg');
  });
});
