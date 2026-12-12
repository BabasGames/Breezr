// Which YouTube video plays a Deezer track: pure rules, fed with what the YouTube Data API returns.

export interface YtVideo {
  id: string; durationSec: number; embeddable: boolean; channelTitle: string; title: string; description: string;
  /** Width over height, when YouTube knows it. */
  ratio?: number;
}
/** `artist` is the main artist only (see `mainArtist`). */
/** `isrc`: the recording's code, the same on the single and the album it is on again. */
export interface TrackQuery { trackId: string; artist: string; title: string; durationSec: number; isrc?: string }
export type Pick = { videoId: string; kind: 'clip' | 'audio'; ratio?: number };

const CLIP_TOLERANCE_SEC = 2;
const AUDIO_TOLERANCE_SEC = 3;
const AUTO_GENERATED = 'Provided to YouTube by';
// Words that make another recording of the song: a video naming one the Deezer title lacks is not the track.
// "version" covers "Orchestral Version", "Piano Version"…; a Deezer title such as "(Taylor's Version)" still matches.
const VARIANTS = [
  'live', 'remix', 'acoustic', 'instrumental', 'karaoke', 'sped up', 'slowed', 'cover', 'lyrics', 'lyric',
  'version', 'orchestral', 'piano', 'mix', 'edit', 'demo', 'stripped', 'unplugged', 'extended', 'reprise', 'nightcore',
];

export function parseIsoDuration(iso: string): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m || iso === 'PT') return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/** Lowercase, no accents, letters and digits of any script kept, everything else a single space. */
export function normalizeName(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * The song name alone: every bracketed part goes ("(Radio Edit - feat. …)", "[ft. …]", "(Live)"), and version
 * suffixes such as " - Remastered 2011". Versions are still told apart: isSameSong checks variant words
 * against the full Deezer title.
 */
export function bareTitle(title: string): string {
  const bare = title
    .replace(/\s*[([][^)\]]*[)\]]/g, ' ')
    .replace(/\s+-\s+(?:[^-]*remaster[^-]*|radio edit|single version|mono|stereo)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  // A title that is only brackets keeps them.
  return bare || title.trim();
}

export function mainArtist(artists: string): string {
  return artists.split(', ')[0].trim();
}

/**
 * YouTube Music's channel for the artist: "<artist> - Topic", dash included. Comparing normalized names alone let
 * a fan channel named "<artist> Topic" pass, and YouTube's channel search can list it first.
 */
export function isTopicChannelOf(channelTitle: string, artist: string): boolean {
  const m = /^(.*) - Topic$/.exec(channelTitle.trim());
  return m !== null && normalizeName(m[1]) === normalizeName(artist);
}

/** The artist's own channel, or its VEVO one. */
function isArtistChannel(channelTitle: string, artist: string): boolean {
  const channel = normalizeName(channelTitle).replace(/ /g, '');
  const name = normalizeName(artist).replace(/ /g, '');
  return channel === name || channel === `${name}vevo`;
}

const hasWord = (text: string, word: string) => ` ${text} `.includes(` ${word} `);

/** Same song: the video title contains the bare Deezer title and adds no "live", "remix"… the track lacks. */
function isSameSong(videoTitle: string, trackTitle: string): boolean {
  // "Single Version" and "Album Version" name the release, not another recording.
  const title = normalizeName(videoTitle).replace(/\b(single|album) version\b/g, ' ').replace(/\s+/g, ' ').trim();
  const wanted = normalizeName(trackTitle);
  // Whole words: "505" must not match "1505".
  if (!hasWord(title, normalizeName(bareTitle(trackTitle)))) return false;
  return VARIANTS.every((v) => !hasWord(title, v) || hasWord(wanted, v));
}

const isAudioUpload = (v: YtVideo) => hasWord(normalizeName(v.title), 'audio') || v.description.startsWith(AUTO_GENERATED);
const near = (v: YtVideo, q: TrackQuery, tolerance: number) => Math.abs(v.durationSec - q.durationSec) <= tolerance;

/** From a plain search: the artist's clip at ±2 s, else the artist's own audio upload at ±3 s. */
export function pickOfficial(videos: YtVideo[], q: TrackQuery): Pick | null {
  const official = videos.filter((v) => v.embeddable && isArtistChannel(v.channelTitle, q.artist) && isSameSong(v.title, q.title));
  const clip = official.find((v) => !isAudioUpload(v) && near(v, q, CLIP_TOLERANCE_SEC));
  if (clip) return { videoId: clip.id, kind: 'clip', ratio: clip.ratio };
  const audio = official.find((v) => isAudioUpload(v) && near(v, q, AUDIO_TOLERANCE_SEC));
  return audio ? { videoId: audio.id, kind: 'audio', ratio: audio.ratio } : null;
}

/** From the artist's "- Topic" channel (YouTube Music): the auto-generated upload of the track at ±3 s. */
export function pickTopic(videos: YtVideo[], q: TrackQuery): Pick | null {
  const audio = videos.find((v) => v.embeddable && isTopicChannelOf(v.channelTitle, q.artist) && v.description.startsWith(AUTO_GENERATED)
    && isSameSong(v.title, q.title) && near(v, q, AUDIO_TOLERANCE_SEC));
  return audio ? { videoId: audio.id, kind: 'audio', ratio: audio.ratio } : null;
}
