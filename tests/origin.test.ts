import { describe, expect, test } from 'bun:test';
import { deezerAppPath, isDeezerUrl } from '../src/shared/origin';

test.each([
  'https://www.deezer.com/fr/',
  // A frame's origin, as Electron gives it.
  'https://www.deezer.com',
  'https://deezer.com/',
  'https://account.deezer.com/login/',
])('trusts %p', (url) => expect(isDeezerUrl(url)).toBe(true));

test.each([
  'https://evildeezer.com/',
  'https://deezer.com.evil.example/',
  'http://www.deezer.com/',
  'https://accounts.google.com/',
  'https://14894270.fls.doubleclick.net/activityi',
  'file:///home/x/offline.html',
  'not a url',
  '',
  undefined,
])('rejects %p', (url) => expect(isDeezerUrl(url)).toBe(false));

import { classifyWindowOpen } from '../src/shared/origin';

test.each([
  ['https://www.facebook.com/dialog/oauth?x=1', 'popup'],
  ['https://facebook.com/login', 'popup'],
  ['https://appleid.apple.com/auth/authorize', 'popup'],
  ['https://accounts.google.com/o/oauth2/auth', 'popup'],
  ['https://www.deezer.com/fr/artist/1', 'external'],
  ['http://example.com/', 'external'],
  ['https://evil.example/?next=facebook.com', 'external'],
  ['https://facebook.com.evil.example/', 'external'],
  ['http://www.facebook.com/', 'external'],
  ['file:///etc/passwd', 'deny'],
  ['smb://attacker/share', 'deny'],
  ['javascript:alert(1)', 'deny'],
  ['not a url', 'deny'],
])('classifyWindowOpen(%p) → %p', (url, expected) => expect(classifyWindowOpen(url)).toBe(expected));

describe('deezerAppPath', () => {
  test('a link of the Deezer app becomes the same page on the website, without the campaign tags', () => {
    expect(deezerAppPath('deezer://www.deezer.com/channels/theholidays?utm_campaign=x&utm_medium=inapp&utm_source=crm&utm_content=cta')).toBe('/channels/theholidays');
    expect(deezerAppPath('deezer://deezer.com/fr/album/302127?autoplay=true')).toBe('/fr/album/302127?autoplay=true');
  });

  test('the short form names the page right after the scheme', () => {
    expect(deezerAppPath('deezer://playlist/1479458365')).toBe('/playlist/1479458365');
    expect(deezerAppPath('DEEZER://track/3135556')).toBe('/track/3135556');
  });

  test('anything else is not one', () => {
    for (const url of ['https://www.deezer.com/fr/', 'deezer://evil.com/x', 'deezer://', 'deezer://www.deezer.com', 'deezer://www.deezer.com//evil.com', 'not a url', 'javascript:alert(1)']) {
      expect({ url, path: deezerAppPath(url) }).toEqual({ url, path: null });
    }
  });
});
