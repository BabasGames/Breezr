import { userAgent } from './variables';
import { join, resolve } from 'path';
import * as Config from './config';
import * as RPC from './rpc/client';
import { log } from './log';
import { runJs, wait } from './functions';
import { BrowserWindow, ipcMain, net, shell, nativeImage, session } from 'electron';
import { setActivity } from './rpc/activity';
import { createSendGate } from './rpc/send-gate';
import { setDeezerLanguage } from './i18n';
import { checkTempoVariables, forgetInsertedTheme } from './theme';
import { applyPageTweaks, forgetPageTweaks } from './page-tweaks';
import { createThemeState, pathEnv } from './theme-runtime';
import { loadSourceCache } from './source-cache';
import { windowBackground } from '../shared/theme-model';
import { createMemoryTrim } from './memory-trim';
import { withTimeout } from './timeout';
import { buildLiveState } from './live-link';
import type { LiveTrack } from '../shared/live';
import { liveLink } from './live-runtime';
import { updateTrayPlayback } from './tray';
import { sourceKey, type ThemeState } from './theme-state';
import { createCoverTracker, thumbnailUrl } from './cover-colour';
import { openSettings, registerSettings } from './settings';
import { classifyWindowOpen, deezerAppPath, isDeezerUrl } from '../shared/origin';
import { readFileSync } from 'fs';

const modalBundlePath = join(__dirname, '..', 'renderer', 'settings-modal.bundle.js');
let modalBundle: string | undefined;
function settingsModalBundle(): string | undefined {
  try {
    modalBundle ??= readFileSync(modalBundlePath, 'utf-8');
  } catch (e) {
    log('Window', 'Settings modal bundle missing — run `bun run build:modal`', String(e));
  }
  return modalBundle;
}

const deezerUrl = 'https://account.deezer.com/login/';
const offlinePagePath = join(__dirname, '..', 'offline.html');
// Chromium reports this when a navigation is replaced by another one, which is not a connection failure.
const ERR_ABORTED = -3;

// Deezer re-renders the player and silently detaches the MutationObservers, so a poll keeps Discord in sync anyway.
const ACTIVITY_POLL_MS = 1500;
const ACTIVITY_DEBOUNCE_MS = 300;
const CLEARED_ACTIVITY = 'cleared';

export let win: BrowserWindow;
let themeState: ThemeState;
const COVER_FETCH_TIMEOUT_MS = 5000;
// A 64 px JPEG is a few KB.
const COVER_MAX_BYTES = 512 * 1024;
/** The cover thumbnail as a small BGRA bitmap, for its average colour. */
async function fetchCoverBitmap(url: string): Promise<Uint8Array> {
  // createCoverTracker only passes Deezer CDN covers (isCoverUrl); no redirect may lead elsewhere.
  const res = await net.fetch(thumbnailUrl(url), { signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS), redirect: 'error' });
  if (!res.ok) throw new Error(`cover ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > COVER_MAX_BYTES) throw new Error('cover too large');
  const image = nativeImage.createFromBuffer(body);
  if (image.isEmpty()) throw new Error('unreadable cover');
  // The full 64 px thumbnail: small bright details (a glowing word) survive for the accent.
  return new Uint8Array(image.toBitmap());
}
const coverTracker = createCoverTracker({
  fetchBitmap: fetchCoverBitmap,
  wanted: () => Boolean(themeState?.coverWanted()),
  onColour: (colours) => themeState?.setCover(colours),
});
let isQuitting = false;
// Incremented on every page load so a watch started for an earlier page stops polling.
let playerWatchId = 0;

let activityPoll: ReturnType<typeof setInterval> | undefined;
let pendingUpdate: ReturnType<typeof setTimeout> | undefined;
let pendingTimeChanged = false;
// A read that resolves after a newer one started is stale and must not overwrite Discord.
let updateSeq = 0;
// What Discord is confirmed to show; it only advances on a successful send, so failed updates get retried.
let sentKey = '';
let sendInFlight = false;
const discordGate = createSendGate();

export async function load(app: Electron.App) {
  const width = Config.get(app, 'window_width') ?? 1920;
  const height = Config.get(app, 'window_height') ?? 1080;
  // The window shows Deezer's background (or the theme's, from the last palette seen) until the page paints.
  const theme = Config.get(app, 'theme');
  const palette = theme.enabled && theme.source !== 'manual' ? loadSourceCache(app.getPath('userData'), sourceKey(theme, pathEnv())) : null;
  win = new BrowserWindow({
    backgroundColor: windowBackground(theme, palette),
    width, height,
    minimizable: true,
    maximizable: true,
    closable: true,
    resizable: true,
    center: true,
    title: 'Breezr',
    icon: join(__dirname, '..', 'img', 'app.png'),
    webPreferences: {
      preload: resolve(__dirname, '..', 'preload.js')
    }
  });
  if (width === 1920 && height === 1080) win.maximize();
  const memoryTrim = createMemoryTrim({ trim: () => collectGarbage(win.webContents) });
  // Trimmed only while out of sight or out of use: never while someone is looking at the page.
  win.on('blur', () => memoryTrim.background());
  win.on('hide', () => memoryTrim.background());
  win.on('minimize', () => memoryTrim.background());
  win.on('focus', () => memoryTrim.foreground());
  win.on('closed', () => memoryTrim.foreground());
  win.focus();
  win.show();
  win.setMenuBarVisibility(process.platform === 'darwin');

  // Applied at dom-ready rather than did-finish-load so Deezer's default colors barely flash.
  win.webContents.on('dom-ready', () => {
    forgetInsertedTheme();
    forgetPageTweaks();
    if (isDeezerPage()) void applyPageTweaks(win.webContents, { animateSidebar: Config.get(app, 'animate_sidebar') });
    void themeState.documentReady();
    if (isDeezerPage()) {
      const bundle = settingsModalBundle();
      if (bundle) runJs(bundle).catch((e) => log('Window', 'Could not inject the settings modal', String(e)));
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === ',' && (input.control || input.meta) && !input.alt && !input.shift) {
      event.preventDefault();
      openSettings(win);
    }
  });

  themeState = createThemeState(app, win);
  registerSettings(app, win, themeState, () => refreshActivity(app));
  win.on('closed', () => themeState.stop());

  session.defaultSession.webRequest.onBeforeSendHeaders((details, callback) => {
    if (details.url.includes('deezer.com'))
      details.requestHeaders['User-Agent'] = userAgent;
    if (details.url.startsWith('https://www.deezer.com/ajax/gw-light.php?method=deezer.adConfig')) // Remove ads
      return callback({ cancel: true });
    callback({ cancel: false, requestHeaders: details.requestHeaders });
  });

  win.on('resized', () => {
    const [w, h] = win.getSize();
    Config.set(app, 'window_width', w);
    Config.set(app, 'window_height', h);
  });

  /**
   * A link meant for Deezer's own app (its in-app messages use them): the system has nothing to open it with, so the
   * same page opens here, without reloading the player. Only when Deezer's own page asks: an ad's frame may not.
   */
  const openInApp = (path: string, from: string | undefined) => {
    if (!isDeezerUrl(from) || !isDeezerPage()) return log('Window', 'Ignored an app link from', from ?? '(unknown)');
    // language=JavaScript
    void runJs(`((path) => {
      const prefix = /^\\/[a-z]{2}(?:-[a-z]{2})?(?=\\/|$)/i;
      const target = prefix.test(path) ? path : (location.pathname.match(prefix)?.[0] ?? '') + path;
      history.pushState(history.state, '', target);
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    })(${JSON.stringify(path)})`).catch((e) => log('Window', 'Could not open', path, String(e)));
  };
  win.webContents.on('will-frame-navigate', (event) => {
    const path = deezerAppPath(event.url);
    if (!path) return;
    event.preventDefault();
    openInApp(path, (event.initiator ?? event.frame)?.origin);
  });
  win.webContents.session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const path = permission === 'openExternal' ? deezerAppPath((details as { externalURL?: string }).externalURL ?? '') : null;
    if (path) openInApp(path, details.requestingUrl);
    callback(path === null);
  });

  win.webContents.setWindowOpenHandler((details) => {
    const appPath = deezerAppPath(details.url);
    if (appPath) {
      // Electron does not say which frame called window.open: the referrer stands in, and without one the link
      // is refused, as all app links were before.
      openInApp(appPath, details.referrer.url);
      return { action: 'deny' };
    }
    // Parsed, exact-host checks: the old substring test let any URL containing "facebook.com" open an in-app window.
    const kind = classifyWindowOpen(details.url);
    if (kind === 'popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          center: true,
          maximizable: true,
          minimizable: true,
          closable: true,
          autoHideMenuBar: true,
          fullscreenable: false,
          resizable: true,
          title: 'Breezr',
          icon: join(__dirname, '..', 'img', 'app.ico'),
        }
      };
    }
    if (kind === 'external') shell.openExternal(details.url);
    return { action: 'deny' };
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === ERR_ABORTED || validatedURL.startsWith('file:')) return;
    log('Window', 'Could not load', validatedURL, `(${errorDescription}), showing the offline page`);
    stopActivityPoll();
    showOfflinePage(errorDescription);
  });

  // The player hooks live in the page, so every full load of Deezer (login redirect, reconnect) needs them again.
  win.webContents.on('did-finish-load', () => {
    playerWatchId++;
    stopActivityPoll();
    if (isDeezerPage()) {
      watchForPlayer(app, playerWatchId);
      runJs('document.documentElement.lang')
        .then((lang: unknown) => setDeezerLanguage(typeof lang === 'string' ? lang : undefined))
        .catch(() => undefined);
    }
  });

  // Discord drops the activity when the connection closes, so resend it once the client is back.
  RPC.client.on('ready', () => {
    sentKey = '';
    discordGate.reset();
    scheduleActivityUpdate(app);
  });

  // Without this, closing to tray would also veto quits coming from the OS (logout, macOS Cmd+Q).
  app.on('before-quit', () => {
    themeState.stop();
    isQuitting = true;
  });

  // While music plays, Deezer's page asks "leave this page?" before it unloads. Breezr has no such dialog: the
  // question was dropped and the window silently refused to close. Whoever closes or reloads it means it.
  win.webContents.on('will-prevent-unload', (event) => event.preventDefault());

  // Must stay synchronous: Electron ignores preventDefault() once the handler has yielded.
  win.on('close', (e) => {
    if (isQuitting) return;
    if (Config.get(app, 'dont_close_to_tray')) {
      // Discord goes once the window is really gone: a close that does not happen must not cut it.
      win.once('closed', () => {
        stopActivityPoll();
        RPC.disconnect().catch(console.error);
      });
      return;
    }
    e.preventDefault();
    win.hide();
  });

  ipcMain.on('update_activity', (_, currentTimeChanged) => {
    scheduleActivityUpdate(app, currentTimeChanged === true);
  });
  ipcMain.on('nav_back', () => win.webContents.navigationHistory.goBack());
  ipcMain.on('nav_forward', () => win.webContents.navigationHistory.goForward());
  ipcMain.on('retry_load', () => loadDeezer());

  // Read the saved source before Deezer loads: the first paint already has the source's colours. Bounded: a
  // path on a stalled network mount must never keep Deezer from loading (the cached palette is used meanwhile,
  // and the watcher catches up later).
  const started = await withTimeout(themeState.start(Config.get(app, 'theme')), 1000);
  if (started === 'timeout') log('Theme', 'Colour source slow to read: loading Deezer without waiting for it');
  await loadDeezer();
}

/** One full garbage collection in Deezer's page, through Chromium's debugging protocol (no flag needed). */
async function collectGarbage(wc: Electron.WebContents) {
  if (wc.isDestroyed()) return;
  const dbg = wc.debugger;
  const attachedHere = !dbg.isAttached();
  if (attachedHere) dbg.attach('1.3');
  try {
    await dbg.sendCommand('HeapProfiler.collectGarbage');
  } finally {
    if (attachedHere && dbg.isAttached()) dbg.detach();
  }
}

async function loadDeezer() {
  // A failed load also rejects here; the did-fail-load listener already swaps in the offline page.
  await win.loadURL(deezerUrl, {
    // The default user agent does not work with Deezer (the player does not update by itself)
    userAgent,
  }).catch(() => undefined);
}

function showOfflinePage(reason: string) {
  win.loadFile(offlinePagePath, { query: { reason } }).catch(console.error);
}

async function watchForPlayer(app: Electron.App, watchId: number) {
  while (watchId === playerWatchId && !win.isDestroyed()) {
    // Rejects while the page is navigating; the next tick simply tries again.
    // A boolean, not the element: Electron 45 rejects results that cannot be cloned (DOM nodes), which read as
    // "no player yet" for good.
    const hasPlayer = await runJs('!!document.querySelector(\'[data-testid="item_title"]\')').catch(() => false);
    if (hasPlayer) {
      // Deezer's stylesheets are loaded by now; checking at dom-ready gave false alarms.
      checkTempoVariables(win.webContents);
      injectPlayerHooks();
      startActivityPoll(app);
      return;
    }
    await wait(50);
  }
}

function startActivityPoll(app: Electron.App) {
  stopActivityPoll();
  activityPoll = setInterval(() => {
    if (win.isDestroyed()) return stopActivityPoll();
    scheduleActivityUpdate(app);
  }, ACTIVITY_POLL_MS);
}

function stopActivityPoll() {
  clearInterval(activityPoll);
  activityPoll = undefined;
}

function injectPlayerHooks() {
  runJs(`document.querySelector('[data-testid="miniplayer_container"] .slider').addEventListener('click', () => ipcRenderer.send('update_activity', true))
         const trackObserver = new MutationObserver(() => ipcRenderer.send('update_activity', false));
         trackObserver.observe(document.querySelector('.marquee-content > [data-testid="item_title"]'), { childList: true, subtree: true, characterData: true });
         const playObserver = new MutationObserver(() => ipcRenderer.send('update_activity', false));
         playObserver.observe(document.querySelector('.chakra-button__group > button[data-testid^="play_button_"]'), { attributes: true, childList: false, subtree: false });
         document.querySelector('.chakra-button__group > button[data-testid^="play_button_"]').addEventListener('click', () => ipcRenderer.send('update_activity', false));`);
  setThumbarButtons();
}

export async function showWindow() {
  win.show();
}

export async function setThumbarButtons() {
  // Taskbar thumbnail buttons exist on Windows only; elsewhere the call fails and only fills the log.
  if (process.platform !== 'win32') return;
  const hasPreviousSong = await runJs('dzPlayer && !!dzPlayer.getPrevSong()');
  const hasNextSong = await runJs('dzPlayer && !!dzPlayer.getNextSong()');
  const isPlaying = await runJs('dzPlayer && dzPlayer.isPlaying()');

  const updated = win.setThumbarButtons([
    {
      icon: nativeImage.createFromPath(join(__dirname, '..', 'img', `previous${hasPreviousSong ? '' : '_inactive'}.png`)),
      click(){ runJs('void dzPlayer.control.prevSong()'); }
    }, {
      icon: nativeImage.createFromPath(join(__dirname, '..', 'img', `${isPlaying ? 'pause' : 'play'}.png`)),
      click(){ runJs('void dzPlayer.control.togglePause()'); }
    }, {
      icon: nativeImage.createFromPath(join(__dirname, '..', 'img', `next${hasNextSong ? '' : '_inactive'}.png`)),
      click(){ runJs('void dzPlayer.control.nextSong()'); }
    }
  ]);
  if (updated) {
    log('Thumbnail Buttons', 'Updated buttons');
  } else {
    log('Thumbnail Buttons', 'Failed to update buttons');
  }
}

const UpdateReason = {
  MUSIC_CHANGED: 'music got changed',
  MUSIC_PAUSED: 'music got paused',
  MUSIC_PLAYED: 'music got played',
  MUSIC_TIME_CHANGED: 'current song time changed',
  MUSIC_NOT_RIGHT_TIME: 'song time wasn\'t the right one'
};

// Skipping tracks fires a burst of events; only the state after the burst is worth sending.
function scheduleActivityUpdate(app: Electron.App, currentTimeChanged = false) {
  if (currentTimeChanged) pendingTimeChanged = true;
  clearTimeout(pendingUpdate);
  pendingUpdate = setTimeout(() => {
    pendingUpdate = undefined;
    const timeChanged = pendingTimeChanged;
    pendingTimeChanged = false;
    updateActivity(app, timeChanged);
  }, ACTIVITY_DEBOUNCE_MS);
}

async function updateActivity(app: Electron.App, currentTimeChanged: boolean) {
  const seq = ++updateSeq;
  const client = RPC.client;
  // language=JavaScript
  const code = `(() => {
      const currentSong = dzPlayer.getCurrentSong();
      const albumId = currentSong?.ALB_ID;
      const trackId = dzPlayer.getSongId() || dzPlayer.getRadioId();
      const radioType = dzPlayer.getRadioType();
      const playerType = dzPlayer.getPlayerType();
      const mediaType = dzPlayer.getMediaType();
      const isLivestreamRadio = playerType === 'radio' && radioType === 'livestream';
      const playerInfo = document.querySelector('[data-testid="miniplayer_container"] .marquee-content')?.textContent;
      const trackName = dzPlayer.getSongTitle() + (currentSong?.VERSION ? ' ' + currentSong?.VERSION : '') ||
                        currentSong?.LIVESTREAM_TITLE || currentSong?.EPISODE_TITLE || playerInfo;
      const albumName = (!isLivestreamRadio ? dzPlayer.getAlbumTitle() : currentSong.LIVESTREAM_TITLE) ||
                        currentSong?.SHOW_NAME || playerInfo;
      const artists = currentSong?.ARTISTS?.map(art => art.ART_NAME)?.join(', ') || dzPlayer.getArtistName() ||
                      currentSong?.SHOW_NAME || playerInfo?.split(' · ')?.[1];
      const firstArtistId = currentSong?.ART_ID;
      const isrc = currentSong?.ISRC;
      const playing = dzPlayer.isPlaying();
      const songTime = Math.floor(dzPlayer.getDuration() * 1000);
      const timeLeft = Math.floor(dzPlayer.getRemainingTime() * 1000);
      const cover = currentSong?.LIVESTREAM_IMAGE_MD5 || currentSong?.EPISODE_IMAGE_MD5 ||
                    currentSong?.SHOW_ART_MD5 || dzPlayer.getCover();
      let coverType = 'misc';
      if (mediaType === 'song') coverType = 'cover';
      if (mediaType === 'episode') coverType = 'talk';
      const coverUrl = \`https://e-cdns-images.dzcdn.net/images/\${coverType}/\${cover}/256x256-000000-80-0-0.jpg\`;
      // The song the queue plays next, with the same fields as above (for the live link).
      const n = dzPlayer.getNextSong();
      const next = n?.__TYPE__ === 'song' ? {
        id: String(n.SNG_ID), title: n.SNG_TITLE + (n.VERSION ? ' ' + n.VERSION : ''),
        artists: n.ARTISTS?.map(art => art.ART_NAME)?.join(', ') || n.ART_NAME || '', album: n.ALB_TITLE || '',
        cover: \`https://e-cdns-images.dzcdn.net/images/cover/\${n.ALB_PICTURE}/256x256-000000-80-0-0.jpg\`,
        duration: Math.round(Number(n.DURATION) * 1000), isrc: n.ISRC || undefined
      } : null;
      return JSON.stringify({
        albumId, trackId, mediaType, playerType, trackName, albumName, artists, playing, songTime, timeLeft, coverUrl,
        isLivestreamRadio, firstArtistId, isrc, next
      });
    })()`;
  const r = await runJs(code).catch(() => null);
  if (!r || seq !== updateSeq) return;
  const result: JSResult = JSON.parse(r);
  void updateTrayPlayback();
  coverTracker.track(result.coverUrl || null);

  // The live link does not depend on Discord: publish before Discord's deduplication and connection checks.
  if (Config.get(app, 'live_link')) {
    const live = buildLiveState({ ...result, trackId: String(result.trackId), coverUrl: result.coverUrl ?? '' }, Date.now());
    if (live) liveLink(app).publish(Config.get(app, 'live_link_show_viewers') ? { ...live, showViewers: true } : live);
  }

  // The duration is part of the key because Deezer reports 0 until the track has loaded.
  const desiredKey = result.playing ? `${result.trackId}|${result.trackName}|${result.songTime}` : CLEARED_ACTIVITY;
  if (desiredKey === sentKey && !currentTimeChanged) return;
  if (sendInFlight || !client.isConnected || !discordGate.take()) {
    if (currentTimeChanged) pendingTimeChanged = true;
    return;
  }

  let reason: string;
  if (!result.playing) reason = UpdateReason.MUSIC_PAUSED;
  else if (sentKey === CLEARED_ACTIVITY) reason = UpdateReason.MUSIC_PLAYED;
  else if (currentTimeChanged) reason = UpdateReason.MUSIC_TIME_CHANGED;
  else if (sentKey.startsWith(`${result.trackId}|${result.trackName}|`)) reason = UpdateReason.MUSIC_NOT_RIGHT_TIME;
  else reason = UpdateReason.MUSIC_CHANGED;
  log('Activity', 'Updating because', reason);
  setThumbarButtons();

  sendInFlight = true;
  const sent = await setActivity({
    client,
    albumId: result.albumId,
    firstArtistId: result.firstArtistId,
    timeLeft: result.timeLeft,
    app,
    trackId: result.trackId,
    trackTitle: result.trackName,
    trackArtists: result.playerType === 'mod' && !result.artists ? 'Unknown' : result.artists || result.playerType.replace(result.playerType[0], result.playerType[0].toUpperCase()),
    albumCover: result.coverUrl || '',
    albumTitle: result.albumName || result.trackName,
    playing: result.playing,
    type: result.mediaType,
    songTime: result.songTime,
    liveUrl: Config.get(app, 'live_link') && Config.get(app, 'live_link_discord') ? liveLink(app).url() ?? undefined : undefined,
  }).then(() => true).catch((reason) => {
    log('Activity', 'Update failed, retrying:', reason?.toString() ?? 'Unknown error');
    return false;
  });
  sendInFlight = false;

  if (sent) {
    discordGate.succeeded();
    sentKey = desiredKey;
    log('Activity', 'Updated');
  } else {
    discordGate.failed();
    if (currentTimeChanged) pendingTimeChanged = true;
  }
}

interface JSResult {
  songTime: number,
  timeLeft: number,
  trackName: string,
  albumId: number,
  playing: boolean,
  coverUrl?: string,
  playerType: 'track' | 'radio' | 'ad' | 'mod',
  artists: string,
  albumName: string,
  isLivestreamRadio: boolean,
  mediaType: string,
  trackId: string,
  firstArtistId: string;
  isrc?: string;
  next?: LiveTrack | null;
}

/** Resend the Discord status even if the track did not change (e.g. the live link button was toggled). */
export function refreshActivity(app: Electron.App) {
  sentKey = '';
  scheduleActivityUpdate(app);
}

function isDeezerPage() {
  return isDeezerUrl(win.webContents.getURL());
}
