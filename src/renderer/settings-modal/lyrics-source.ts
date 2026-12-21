import {
  deezerLyrics, replaceLyrics, trackIdOf, wantedLyrics, type AltChoice, type AltTrack, type AltVersion,
} from '../../shared/alt-lyrics';
import type { BreezrBridge } from '../../shared/settings-types';
import { deezerInternals } from './deezer-internals';
import { toast } from './toast';
import { startLyricsMenu, type LyricsMenuLabels } from './lyrics-menu';

interface Song {
  SNG_ID?: string | number; SNG_TITLE?: string; VERSION?: string; ART_NAME?: string; ALB_TITLE?: string;
  DURATION?: string | number; LYRICS_ID?: string | number; FALLBACK?: { SNG_ID?: string | number };
}
interface Player {
  getCurrentSong(this: unknown, key?: string, ...rest: unknown[]): unknown;
  getNextSong(): Song | null | undefined;
  getTrackList(): Song[] | null | undefined;
}

const QUERY = 'GetLyrics';
// Deezer's own "read the player again": it changes nothing in the player.
const REREAD_PLAYER = 'components/Player/music/UPDATED_TRACKLIST';
const RETRY_MS = 60_000;
const PLAIN_WAIT_MS = 3000;

const sleep = (ms: number) => new Promise<null>((resolve) => { setTimeout(() => resolve(null), ms); });

const player = () => (window as unknown as { dzPlayer?: Player }).dzPlayer;
const isSong = (song: unknown): song is Song => typeof song === 'object' && song !== null && 'SNG_ID' in song;
const hasLyrics = (song: Song) => Number(song.LYRICS_ID) > 0;

function altTrack(id: string, song: Song): AltTrack {
  const title = [song.SNG_TITLE, song.VERSION].filter(Boolean).join(' ');
  return { id, title, artist: song.ART_NAME ?? '', album: song.ALB_TITLE ?? '', durationSec: Math.round(Number(song.DURATION)) };
}

/**
 * Lyrics from LRCLIB in Deezer's own lyrics view: the ones the user picked for the track, or the first ones found when
 * Deezer has none that are synced. Deezer keeps drawing them; only its answer to the lyrics query changes. Off, nothing is touched.
 */
export function startLyricsSource(opts: { enabled: () => boolean; api: BreezrBridge['lyrics']; labels: LyricsMenuLabels & { credit: string; switched: string } }) {
  const { enabled, api, labels } = opts;
  /** What the last answer showed, and whether Deezer had lyrics, for the menu. */
  const shown = new Map<string, { now: AltChoice; deezer: boolean }>();
  /** Tracks without lyrics on Deezer that LRCLIB has. */
  const awake = new Set<string>();
  const checked = new Map<string, number>();

  const currentSong = (): Song | null => {
    const song = player()?.getCurrentSong();
    return isSong(song) ? song : null;
  };
  const songOf = (id: string): Song | undefined => [currentSong(), player()?.getNextSong(), ...(player()?.getTrackList() ?? [])]
    .find((s): s is Song => isSong(s) && [s.SNG_ID, s.FALLBACK?.SNG_ID].some((x) => String(x) === id));

  async function rewrite(id: string, response: Response): Promise<Response> {
    const payload: unknown = await response.clone().json();
    const deezer = deezerLyrics(payload);
    const wanted = wantedLyrics({ choice: await api.choice(id), deezer });
    shown.set(id, { now: 'deezer', deezer: deezer !== 'none' });
    const song = wanted === 'deezer' ? undefined : songOf(id);
    if (!song) return response;
    const track = altTrack(id, song);
    // Deezer's plain lyrics are ready: a slow LRCLIB does not hold them back for long.
    const asked = api.versions(track);
    const versions = await (deezer === 'plain' ? Promise.race([asked, sleep(PLAIN_WAIT_MS)]) : asked) ?? [];
    const version = versions.find((v) => v.id === wanted) ?? (wanted === 'any' || deezer === 'none' ? versions[0] : undefined);
    const next = version && replaceLyrics(payload, version, { durationMs: track.durationSec * 1000, credit: labels.credit });
    if (!next) return response;
    shown.set(id, { now: version.id, deezer: deezer !== 'none' });
    // Breezr's own doing, not the user's pick: say so.
    if (wanted === 'any' && document.querySelector('.player-lyrics-full')) toast(labels.switched);
    return new Response(JSON.stringify(next), { status: response.status, headers: { 'Content-Type': 'application/json' } });
  }

  const original = window.fetch;
  window.fetch = async function (this: unknown, ...args: Parameters<typeof fetch>) {
    const id = enabled() ? trackIdOf(args[1]?.body) : null;
    const response = await original.apply(this as Window, args);
    if (id === null || !response.ok) return response;
    // Whatever goes wrong here, Deezer gets its own answer.
    return rewrite(id, response).catch(() => response);
  };

  const refetch = async () => { await deezerInternals()?.client.refetchQueries({ include: [QUERY] }); };
  const reread = () => { deezerInternals()?.store.dispatch({ type: REREAD_PLAYER }); };

  let wrapped = false;
  /** Deezer hides its lyrics button when the track has no lyrics id: tracks LRCLIB knows read as having one. */
  function wrapReader() {
    const p = player();
    if (wrapped || !p) return;
    wrapped = true;
    const read = p.getCurrentSong;
    p.getCurrentSong = function (key, ...rest) {
      const value = read.call(this, key, ...rest);
      if (awake.size === 0 || (key && key !== 'LYRICS_ID')) return value;
      const song = key ? read.call(this) : value;
      if (!isSong(song) || hasLyrics(song) || !awake.has(String(song.SNG_ID))) return value;
      return key ? 1 : { ...song, LYRICS_ID: 1 };
    };
  }

  /** The track playing, and the next one so its button is there from the start. */
  async function lookForMissing() {
    if (!enabled()) return;
    for (const song of [currentSong(), player()?.getNextSong()]) {
      if (!isSong(song) || hasLyrics(song)) continue;
      const id = String(song.SNG_ID);
      if (awake.has(id) || Date.now() < (checked.get(id) ?? 0)) continue;
      checked.set(id, Infinity);
      const versions = await api.versions(altTrack(id, song)).catch(() => null);
      if (versions === null) checked.set(id, Date.now() + RETRY_MS);
      if (!versions?.length || !enabled()) continue;
      wrapReader();
      awake.add(id);
      if (String(currentSong()?.SNG_ID) === id) reread();
    }
  }
  setInterval(() => void lookForMissing(), 1000);

  /** The track of the open lyrics view. */
  const viewTrack = (): string | null => {
    for (const query of deezerInternals()?.client.getObservableQueries().values() ?? []) {
      if (query.queryName === QUERY && query.variables?.trackId) return String(query.variables.trackId);
    }
    return null;
  };

  startLyricsMenu({
    labels,
    available: () => enabled() && deezerInternals() !== null,
    async open() {
      const id = viewTrack();
      const song = id === null ? undefined : songOf(id);
      if (id === null || !song) return null;
      const state = shown.get(id) ?? { now: 'deezer' as const, deezer: true };
      const versions: AltVersion[] | null = await api.versions(altTrack(id, song)).catch(() => null);
      return {
        now: state.now, deezer: state.deezer, versions,
        async pick(choice: AltChoice) {
          await api.choose(id, choice);
          await refetch();
        },
      };
    },
  });

  return {
    /** The setting changed: lyrics on screen and the lyrics button follow at once. */
    changed() {
      checked.clear();
      if (!enabled() && awake.size > 0) {
        awake.clear();
        reread();
      }
      void lookForMissing();
      void refetch().catch(() => undefined);
    },
  };
}
