import { describe, expect, test } from 'bun:test';
import {
  bareTitle, isTopicChannelOf, mainArtist, normalizeName, parseIsoDuration, pickOfficial, pickTopic,
  type TrackQuery, type YtVideo,
} from '../server/src/youtube-pick';
import search505 from './fixtures/youtube/505-search.json';
import topic505 from './fixtures/youtube/505-topic.json';
import searchDollar from './fixtures/youtube/dollar-search.json';
import topicDollar from './fixtures/youtube/dollar-topic.json';
import searchLucky from './fixtures/youtube/lucky-search.json';

// Durations as Deezer gives them; the fixtures are YouTube's real answers (2026-11-07).
const q505: TrackQuery = { trackId: '4315389', artist: 'Arctic Monkeys', title: '505', durationSec: 253 };
const qDollar: TrackQuery = { trackId: '445997982', artist: 'Aloe Blacc', title: 'I Need A Dollar', durationSec: 243 };
const qLucky: TrackQuery = { trackId: '66609426', artist: 'Daft Punk', title: 'Get Lucky (feat. Pharrell Williams & Nile Rodgers)', durationSec: 248 };

const video = (over: Partial<YtVideo>): YtVideo => ({
  id: 'x', durationSec: 253, embeddable: true, channelTitle: 'Arctic Monkeys', title: 'Arctic Monkeys - 505', description: '', ...over,
});

describe('pickOfficial (first search)', () => {
  test('fan uploads and lyrics videos are never picked, even at the right duration', () => {
    expect(pickOfficial(search505 as YtVideo[], q505)).toBeNull();
  });

  test('the artist\'s own audio upload is picked; label and fan channels are not', () => {
    expect(pickOfficial(searchDollar as YtVideo[], qDollar)).toEqual({ videoId: 'Pqj119D9kDg', kind: 'audio' });
  });

  test('a VEVO "Official Audio" counts as the official audio', () => {
    expect(pickOfficial(searchLucky as YtVideo[], qLucky)).toEqual({ videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('a clip from the artist at ±2 s is a clip; at 3 s off it is not', () => {
    const clip = video({ id: 'clip', title: 'Arctic Monkeys - 505 (Official Video)', durationSec: 254 });
    expect(pickOfficial([clip], q505)).toEqual({ videoId: 'clip', kind: 'clip' });
    expect(pickOfficial([{ ...clip, durationSec: 256 }], q505)).toBeNull();
  });

  test('a clip wins over an audio upload, whatever their order', () => {
    const audio = video({ id: 'audio', title: 'Arctic Monkeys - 505 (Official Audio)', durationSec: 253 });
    const clip = video({ id: 'clip', title: 'Arctic Monkeys - 505 (Official Video)', durationSec: 253 });
    expect(pickOfficial([audio, clip], q505)).toEqual({ videoId: 'clip', kind: 'clip' });
  });

  test('a video that cannot be embedded is skipped', () => {
    const clip = video({ id: 'clip', title: 'Arctic Monkeys - 505 (Official Video)', embeddable: false });
    expect(pickOfficial([clip], q505)).toBeNull();
  });

  test('a live or remix version from the artist is not the track', () => {
    expect(pickOfficial([video({ id: 'live', title: 'Arctic Monkeys - 505 (Live)' })], q505)).toBeNull();
  });
});

describe('pickTopic (YouTube Music audio)', () => {
  const topicUpload = (title: string, durationSec: number) => video({
    id: 'topic', title, durationSec, channelTitle: 'JVKE - Topic', description: 'Provided to YouTube by The Orchard Enterprises',
  });

  test('another version of the song is not the track (golden hour, orchestral)', () => {
    const q: TrackQuery = { trackId: '1898901177', artist: 'JVKE', title: 'golden hour', durationSec: 209 };
    for (const title of ['golden hour (Orchestral Version)', 'golden hour (piano version)', 'golden hour (Extended Mix)', 'golden hour (Demo)']) {
      expect({ title, pick: pickTopic([topicUpload(title, 209)], q) }).toEqual({ title, pick: null });
    }
    expect(pickTopic([topicUpload('golden hour', 209)], q)).not.toBeNull();
  });

  test('a single or album version is the same recording', () => {
    const q: TrackQuery = { trackId: '1645426722', artist: 'JVKE', title: 'golden hour', durationSec: 209 };
    expect(pickTopic([topicUpload('golden hour (Single Version)', 209)], q)).not.toBeNull();
    expect(pickTopic([topicUpload('golden hour (Album Version)', 209)], q)).not.toBeNull();
  });

  test('a version named in the Deezer title still matches', () => {
    const q: TrackQuery = { trackId: '1', artist: 'JVKE', title: 'golden hour (Orchestral Version)', durationSec: 210 };
    expect(pickTopic([topicUpload('golden hour (Orchestral Version)', 210)], q)).not.toBeNull();
  });

  test('505: the studio version, not the live ones', () => {
    expect(pickTopic(topic505 as YtVideo[], q505)).toEqual({ videoId: 'qU9mHegkTc4', kind: 'audio' });
  });

  test('I Need A Dollar: the album version, not "Live In Studio"', () => {
    expect(pickTopic(topicDollar as YtVideo[], qDollar)).toEqual({ videoId: 'cV9mMLDKIbI', kind: 'audio' });
  });

  test('a feat. written differently still matches; a remix does not', () => {
    const provided = 'Provided to YouTube by Columbia';
    const remix = video({ id: 'remix', channelTitle: 'Daft Punk - Topic', title: 'Get Lucky (Daft Punk Remix)', durationSec: 633, description: provided });
    const feat = video({ id: 'feat', channelTitle: 'Daft Punk - Topic', title: 'Get Lucky (feat. Pharrell Williams and Nile Rodgers)', durationSec: 248, description: provided });
    expect(pickTopic([remix, feat], qLucky)).toEqual({ videoId: 'feat', kind: 'audio' });
    expect(pickTopic([remix], qLucky)).toBeNull();
  });

  test('only auto-generated uploads ("Provided to YouTube by") count', () => {
    expect(pickTopic([video({ id: 'a', channelTitle: 'Arctic Monkeys - Topic', title: '505' })], q505)).toBeNull();
  });
});

describe('names and titles', () => {
  test('bare title strips feat and remaster', () => {
    expect(bareTitle('Get Lucky (feat. Pharrell Williams & Nile Rodgers)')).toBe('Get Lucky');
    expect(bareTitle('505 - Remastered 2011')).toBe('505');
    expect(bareTitle('Song [ft. Someone]')).toBe('Song');
    expect(bareTitle('Song - Radio Edit')).toBe('Song');
  });

  test('Deezer\'s real titles: any bracketed part goes, the song name stays', () => {
    expect(bareTitle('Get Lucky (Radio Edit - feat. Pharrell Williams and Nile Rodgers)')).toBe('Get Lucky');
    expect(bareTitle('(I Can\'t Get No) Satisfaction')).toBe('Satisfaction');
    const real = { ...qLucky, title: 'Get Lucky (Radio Edit - feat. Pharrell Williams and Nile Rodgers)' };
    expect(pickOfficial(searchLucky as YtVideo[], real)).toEqual({ videoId: '5NV6Rdv1a3I', kind: 'audio' });
  });

  test('a live track on Deezer may match a live upload', () => {
    const live = { ...q505, title: '505 (Live)', durationSec: 276 };
    expect(pickTopic(topic505 as YtVideo[], live)).toEqual({ videoId: 'IEpEg9RNOUQ', kind: 'audio' });
  });

  test('main artist is the first of the list', () => {
    expect(mainArtist('Daft Punk, Pharrell Williams')).toBe('Daft Punk');
    expect(mainArtist('Queen')).toBe('Queen');
  });

  test('normalize keeps non-Latin letters', () => {
    expect(normalizeName('宇多田ヒカル')).not.toBe('');
    expect(isTopicChannelOf('宇多田ヒカル - Topic', '宇多田ヒカル')).toBe(true);
    expect(normalizeName('Beyoncé')).toBe('beyonce');
    expect(isTopicChannelOf('Arctic Monkeys - Topic', 'Arctic Monkeys')).toBe(true);
    expect(isTopicChannelOf('Alex Turner - Topic', 'Arctic Monkeys')).toBe(false);
  });

  test('only a real YouTube Music channel counts, with its " - Topic" suffix', () => {
    // A fan channel named "Shawn Mendes Topic" came first in YouTube's channel search and hid the real ones.
    expect(isTopicChannelOf('Shawn Mendes Topic', 'Shawn Mendes')).toBe(false);
    expect(isTopicChannelOf('Shawn Mendes - Topic ', 'Shawn Mendes')).toBe(true);
    expect(isTopicChannelOf('Shawn Mendes - Topic Fans', 'Shawn Mendes')).toBe(false);
  });

  test('ISO 8601 durations', () => {
    expect(parseIsoDuration('PT4M14S')).toBe(254);
    expect(parseIsoDuration('PT10M')).toBe(600);
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723);
    expect(parseIsoDuration('junk')).toBe(0);
  });
});
