import { readFileSync, writeFileSync } from 'fs';
import { isChoiceId, isTrackId, pickVersions, type AltChoice, type AltTrack, type AltVersion } from '../shared/alt-lyrics';
import { log as defaultLog } from './log';

const BASE_URL = 'https://lrclib.net';
const USER_AGENT = 'Breezr (https://github.com/BabasGames/Breezr)';
const MAX_BYTES = 2_000_000;
const MAX_TRACKS = 200;
const MAX_CHOICES = 2000;
const MAX_VERSIONS = 5;

const isChoice = (v: unknown): v is AltChoice => v === 'deezer' || isChoiceId(v);

/**
 * LRCLIB's lyrics for a track, and which ones the user picked. Lyrics stay in memory only: the file holds, for each
 * track, the number of the chosen version.
 */
export function createLrclib(opts: { file: string; fetch?: typeof fetch; timeoutMs?: number; log?: (...m: string[]) => void }) {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 6000;
  const log = opts.log ?? ((...m: string[]) => defaultLog('Lyrics', ...m));
  const known = new Map<string, AltVersion[]>();
  const inFlight = new Map<string, Promise<AltVersion[] | null>>();

  const choices = new Map<string, AltChoice>();
  try {
    const saved = (JSON.parse(readFileSync(opts.file, 'utf-8')) as { choices?: unknown }).choices;
    for (const entry of Array.isArray(saved) ? saved as unknown[] : []) {
      if (Array.isArray(entry) && isTrackId(entry[0]) && isChoice(entry[1])) choices.set(entry[0], entry[1]);
    }
  } catch {
    // No choice made yet.
  }

  /** The JSON answer, null when LRCLIB has no such entry. Throws on a failure. */
  async function call(path: string, params: Record<string, string> = {}): Promise<unknown> {
    const url = new URL(path, BASE_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    const read = async () => {
      const res = await doFetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error('answer too long');
      return JSON.parse(text) as unknown;
    };
    try {
      return await Promise.race([read(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookup(track: AltTrack): Promise<AltVersion[] | null> {
    const names = { artist_name: track.artist, track_name: track.title };
    const [exact, search] = await Promise.allSettled([
      call('/api/get', { ...names, album_name: track.album, duration: String(track.durationSec) }),
      call('/api/search', names),
    ]);
    for (const r of [exact, search]) if (r.status === 'rejected') log('LRCLIB failed:', String(r.reason));
    const found = [
      ...(exact.status === 'fulfilled' ? [exact.value] : []),
      ...(search.status === 'fulfilled' && Array.isArray(search.value) ? search.value as unknown[] : []),
    ];
    const versions = pickVersions(found, track.durationSec, MAX_VERSIONS);
    // Half an answer is still worth showing, but "nothing" is only true when both answered.
    return versions.length === 0 && (exact.status === 'rejected' || search.status === 'rejected') ? null : versions;
  }

  /** The chosen version may have left the search results: fetched by its number, so the choice keeps working. */
  async function withChoice(track: AltTrack, versions: AltVersion[]): Promise<AltVersion[]> {
    const id = choices.get(track.id);
    if (typeof id !== 'number' || versions.some((v) => v.id === id)) return versions;
    try {
      const [mine] = pickVersions([await call(`/api/get/${id}`)], track.durationSec);
      return mine ? [...versions, mine] : versions;
    } catch (e) {
      log('LRCLIB failed:', String(e));
      return versions;
    }
  }

  return {
    /** The versions LRCLIB has for this track; null when it could not be asked. */
    async versions(track: AltTrack): Promise<AltVersion[] | null> {
      const hit = known.get(track.id);
      if (hit) return hit;
      let pending = inFlight.get(track.id);
      if (!pending) {
        pending = lookup(track).then(async (versions) => {
          if (!versions) return null;
          const all = await withChoice(track, versions);
          known.set(track.id, all);
          // Maps keep insertion order: the first key is the oldest entry.
          if (known.size > MAX_TRACKS) known.delete(known.keys().next().value as string);
          return all;
        }).finally(() => inFlight.delete(track.id));
        inFlight.set(track.id, pending);
      }
      return pending;
    },
    choice: (trackId: string): AltChoice | null => choices.get(trackId) ?? null,
    choose(trackId: string, choice: AltChoice) {
      if (!isTrackId(trackId) || !isChoice(choice)) return;
      choices.delete(trackId);
      choices.set(trackId, choice);
      if (choices.size > MAX_CHOICES) choices.delete(choices.keys().next().value as string);
      try {
        writeFileSync(opts.file, JSON.stringify({ choices: [...choices] }));
      } catch (e) {
        log('Could not save the choice:', String(e));
      }
    },
  };
}
