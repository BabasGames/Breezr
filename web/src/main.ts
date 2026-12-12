import { currentState, ID_PATTERN, isStale, lineIndexAt, positionAt, type LiveState, type LyricsResult } from '../../src/shared/live';
import { createAhead } from './ahead';
import { createAudio } from './audio';
import { loadI18n } from './i18n';
import { createClock } from './sync';
import { openLiveStream } from './stream';
import { createView } from './view';
import { lyricsTime, nextMode, type Mode, type ModeEvent } from './music';
import { loadYouTubePlayer } from './youtube-player';

type Message =
  | { status: 'live'; state: LiveState; receivedAt: number; serverNow: number; viewers?: number }
  | { status: 'idle'; serverNow: number }
  | { status: 'unknown' };

async function start() {
  const t = await loadI18n();
  const view = createView(t);
  const id = location.pathname.split('/').pop() ?? '';
  if (!ID_PATTERN.test(id)) {
    view.setStatus('inactive');
    return;
  }

  let live: Extract<Message, { status: 'live' }> | null = null;
  let clock = createClock(Date.now(), Date.now());
  let trackId: string | null = null;
  let lyrics: LyricsResult | null = null;
  // Breezr's last word, moved on to the announced next track once the current one is over.
  const current = () => {
    if (!live) return null;
    const now = clock.serverTime(Date.now());
    const { state, receivedAt } = currentState(live.state, now, live.receivedAt);
    return { state, position: positionAt(state, now, receivedAt) };
  };

  // Only asked once the viewer turned music on. A busy or throttled server (429, 503) gets one more try a few
  // seconds later; then, as for "no key" or "no quota left", the track plays without music.
  async function trackVideo(forTrack: string, retry = true): Promise<{ videoId: string; ratio?: number } | null> {
    try {
      const res = await fetch(`/api/live/${id}/video?track=${encodeURIComponent(forTrack)}`);
      // The track just started and may be skipped: the server asks to wait before spending a search on it.
      if (res.status === 425) {
        const body = (await res.json().catch(() => ({}))) as { retryInMs?: number };
        await new Promise((r) => setTimeout(r, Math.min(Math.max(body.retryInMs ?? 1000, 200), 5000)));
        return forTrack === trackId ? trackVideo(forTrack, retry) : null;
      }
      if (res.status === 503) {
        const body = (await res.clone().json().catch(() => ({}))) as { dailyLimit?: boolean; resetAt?: number };
        // Out of searches for the day: trying again would not help, and the viewer learns when music comes back.
        if (body.dailyLimit) {
          if (forTrack === trackId) view.setMusicLimit(typeof body.resetAt === 'number' ? body.resetAt : null);
          return null;
        }
      }
      if ((res.status === 429 || res.status === 503) && retry) {
        await new Promise((r) => setTimeout(r, 4000));
        return forTrack === trackId || forTrack === live?.state.next?.id ? trackVideo(forTrack, false) : null;
      }
      if (!res.ok) return null;
      const body = (await res.json()) as { videoId?: unknown; ratio?: number };
      return typeof body.videoId === 'string' ? { videoId: body.videoId, ratio: body.ratio } : null;
    } catch {
      return null;
    }
  }
  const videosAhead = createAhead((forTrack) => trackVideo(forTrack));
  const audio = createAudio({
    trackVideo: async (forTrack) => {
      const video = await videosAhead.take(forTrack);
      if (video && forTrack === trackId) {
        view.setVideoShape(video.ratio);
        view.setMusicLimit(undefined);
      }
      return video;
    },
    player: (first) => loadYouTubePlayer(document.getElementById('video') as HTMLElement, first, {
      error: (code) => audio.reportError(code),
      blocked: () => audio.reportBlocked(),
    }),
    onUnavailable: (on) => view.setMusicUnavailable(on),
    onMuted: (muted, blocked) => view.setMuted(muted, blocked),
  });

  // The viewer's choice holds for the whole visit, through pauses and idle spells.
  let mode: Mode = 'choice';
  const apply = (event: ModeEvent) => {
    const next = nextMode(mode, event);
    if (next === mode) return;
    mode = next;
    view.setMode(mode);
    if (mode === 'music') audio.enable();
    else audio.disable();
  };
  view.setMode(mode);
  view.onChoice({
    listen: () => apply('listen'),
    lyricsOnly: () => apply('lyricsOnly'),
    toggleVideo: () => apply('toggleVideo'),
    toggleMute: () => audio.toggleMute(),
    setVolume: (percent) => audio.setVolume(percent),
  });
  const savedVolume = view.savedVolume();
  if (savedVolume !== null) audio.setVolume(savedVolume);
  const silence = () => audio.disable();

  const lyricsAhead = createAhead(async (forTrack) => {
    try {
      const res = await fetch(`/api/live/${id}/lyrics?track=${encodeURIComponent(forTrack)}`);
      return res.ok ? (await res.json()) as LyricsResult : null;
    } catch {
      return null;
    }
  });

  async function loadLyrics(forTrack: string) {
    // A failure is shown as "no lyrics".
    const result = await lyricsAhead.take(forTrack) ?? { kind: 'none' };
    // A newer track may have started while this one was loading.
    if (forTrack !== trackId) return;
    lyrics = result;
    view.setLyrics(result);
  }

  /** Shows the track playing now, if it changed, and gets the next one ready as soon as it is announced. */
  const follow = () => {
    const playing = current();
    if (!live || !playing) return;
    const { track } = playing.state;
    if (track.id !== trackId) {
      trackId = track.id;
      lyrics = null;
      view.setTrack(track);
      // The new track's own position: the slot must not start it where the previous one stopped.
      audio.load(track, playing.position, playing.state.playing);
      void loadLyrics(trackId);
    }
    const { next } = playing.state;
    if (!next) return;
    lyricsAhead.prepare(next.id);
    view.prepareCover(next.cover);
    // Never asked for viewers who only read the lyrics.
    if (mode === 'music') videosAhead.prepare(next.id);
  };

  const onMessage = (data: string) => {
    view.setReconnecting(false);
    const message = JSON.parse(data) as Message;
    if ('serverNow' in message) clock = createClock(message.serverNow, Date.now());
    if (message.status !== 'live') {
      live = null;
      trackId = null;
      silence();
      view.setViewers(null);
      view.setStatus(message.status === 'idle' ? 'idle' : 'inactive');
      return;
    }
    live = message;
    follow();
    // Back from idle with music on: start again (muted if the browser no longer allows sound).
    if (mode === 'music' && !audio.enabled()) audio.enable();
    view.setStatus(message.state.playing ? 'live' : 'paused');
    view.setViewers(typeof message.viewers === 'number' ? message.viewers : null);
  };
  openLiveStream(`/api/live/${id}/events`, {
    message: onMessage,
    connected: () => view.setReconnecting(false),
    reconnecting: () => view.setReconnecting(true),
  });

  // The stream stays open when Breezr goes silent (PC asleep, app closed): notice it here. Checked from the
  // timer, which keeps running in a hidden tab, so a video does not play on alone.
  const checkStale = () => {
    if (live && isStale(live.receivedAt, clock.serverTime(Date.now()))) {
      live = null;
      trackId = null;
      silence();
      view.setStatus('idle');
      view.setViewers(null);
    }
  };
  const frame = () => {
    checkStale();
    follow();
    const playing = current();
    if (playing) {
      const position = lyricsTime(mode, audio.timeMs(), playing.position);
      view.setProgress(position, playing.state.track.duration);
      if (lyrics?.kind === 'synced') view.setLine(lineIndexAt(lyrics.lines, position));
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  // The video is driven from a timer: animation frames stop in a hidden tab, the music does not.
  setInterval(() => {
    checkStale();
    follow();
    const playing = current();
    if (playing) audio.sync(playing.position, playing.state.playing);
    if (audio.started()) view.showVideo();
  }, 250);
}

void start();
