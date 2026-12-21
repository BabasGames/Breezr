import { parseLrc, type TimedLine } from './lrc';

// Lyrics from LRCLIB shown by Deezer's own lyrics view: its answer to the lyrics query is rewritten before the view
// reads it. Nothing here touches the page, and any answer that is not the expected one is left alone.

/** One set of synced lyrics on LRCLIB. */
export interface AltVersion { id: number; lines: TimedLine[] }
/** What the user picked for a track: Deezer's lyrics, or an LRCLIB version. */
export type AltChoice = 'deezer' | number;
export interface AltTrack { id: string; title: string; artist: string; album: string; durationSec: number }

const DURATION_TOLERANCE_SEC = 3;
const MAX_VERSIONS = 5;
const MAX_TEXT = 300;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The words alone: two entries that differ by case or punctuation are the same lyrics to the user. */
const wordsOf = (lines: TimedLine[]) => lines.map((l) => l.text).join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The versions worth offering: synced, as long as the track (or they would drift), each text once. */
export function pickVersions(records: unknown, durationSec: number, max = MAX_VERSIONS): AltVersion[] {
  const versions: AltVersion[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(records) ? records as unknown[] : []) {
    if (!isObj(r) || !isChoiceId(r.id) || typeof r.syncedLyrics !== 'string' || typeof r.duration !== 'number') continue;
    if (Math.abs(r.duration - durationSec) > DURATION_TOLERANCE_SEC) continue;
    const lines = parseLrc(r.syncedLyrics);
    const words = wordsOf(lines);
    if (!words || seen.has(words)) continue;
    seen.add(words);
    versions.push({ id: r.id, lines });
    if (versions.length === max) break;
  }
  return versions;
}

export const isChoiceId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
export const isTrackId = (v: unknown): v is string => typeof v === 'string' && /^-?\d{1,20}$/.test(v);

export function validateAltTrack(raw: unknown): AltTrack | null {
  if (!isObj(raw) || !isTrackId(raw.id)) return null;
  const text = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_TEXT;
  if (!text(raw.title) || !raw.title.trim() || !text(raw.artist) || !raw.artist.trim() || !text(raw.album)) return null;
  if (!Number.isInteger(raw.durationSec) || (raw.durationSec as number) < 1 || (raw.durationSec as number) > 86_400) return null;
  return { id: raw.id, title: raw.title, artist: raw.artist, album: raw.album, durationSec: raw.durationSec as number };
}

/** The track of a request body, when it is Deezer's lyrics query. */
export function trackIdOf(body: unknown): string | null {
  if (typeof body !== 'string' || !body.includes('GetLyrics')) return null;
  try {
    const query = JSON.parse(body) as { operationName?: unknown; variables?: { trackId?: unknown } };
    const id = query.operationName === 'GetLyrics' ? query.variables?.trackId : null;
    return isTrackId(id) ? id : null;
  } catch {
    return null;
  }
}

const trackIn = (payload: unknown): Obj | null => {
  const track = isObj(payload) && isObj(payload.data) ? payload.data.track : null;
  return isObj(track) && 'lyrics' in track ? track : null;
};

/** What Deezer has for the track: lyrics that follow the music, plain ones, or none. */
export type DeezerLyrics = 'synced' | 'plain' | 'none';

/** An answer we cannot read counts as synced: nothing is replaced. */
export function deezerLyrics(payload: unknown): DeezerLyrics {
  const track = trackIn(payload);
  if (!track) return 'synced';
  if (!isObj(track.lyrics)) return 'none';
  const { text, synchronizedLines, synchronizedWordByWordLines } = track.lyrics;
  if ([synchronizedLines, synchronizedWordByWordLines].some((l) => Array.isArray(l) && l.length > 0)) return 'synced';
  return text ? 'plain' : 'none';
}

/** Which lyrics to show: Deezer's, a given LRCLIB version, or `any` LRCLIB one when Deezer has none that are synced. */
export function wantedLyrics(state: { choice: AltChoice | null; deezer: DeezerLyrics }): 'deezer' | 'any' | number {
  if (typeof state.choice === 'number') return state.choice;
  return state.deezer === 'synced' || (state.choice === 'deezer' && state.deezer === 'plain') ? 'deezer' : 'any';
}

function stamp(ms: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `[${two(Math.floor(ms / 60_000))}:${two(Math.floor(ms / 1000) % 60)}.${two(Math.floor(ms / 10) % 100)}]`;
}

/** Deezer's answer with the version's lines instead of its own; null when the answer is not the expected one. */
export function replaceLyrics(payload: unknown, version: AltVersion, opts: { durationMs: number; credit: string }): unknown {
  const track = trackIn(payload);
  if (!track) return null;
  // An empty line marks a pause: not shown, but the line before it ends there.
  const synchronizedLines = version.lines.map(({ t, text }, i) => ({
    lrcTimestamp: stamp(t), line: text, lineTranslated: null, milliseconds: t,
    duration: Math.max(0, (version.lines[i + 1]?.t ?? Math.max(opts.durationMs, t)) - t), __typename: 'LyricsSynchronizedLine',
  })).filter((l) => l.line !== '');
  const lyrics = {
    // Deezer caches lyrics by id: keeping its own makes the open view change in place.
    id: isObj(track.lyrics) && typeof track.lyrics.id === 'string' ? track.lyrics.id : `breezr-${version.id}`,
    text: synchronizedLines.map((l) => l.line).join('\n'),
    synchronizedWordByWordLines: null, synchronizedLines, licence: opts.credit, copyright: null, writers: null, __typename: 'Lyrics',
  };
  return { ...(payload as Obj), data: { ...((payload as Obj).data as Obj), track: { ...track, lyrics } } };
}
