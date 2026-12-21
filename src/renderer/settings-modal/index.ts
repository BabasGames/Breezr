import { bridge } from './bridge';
import { createModal } from './modal';
import { createTranslator } from '../../shared/i18n';
import { startTopbarButtons } from './topbar-buttons';
import { startLyricsShareButton } from './lyrics-share';
import { startLyricsPage, type CalmSettings } from './lyrics-calm';
import { startLyricsSource } from './lyrics-source';
import { createColourFade, type ColourFade } from './colour-fade';

declare global {
  // Called by the main process around a style sheet change (src/main/theme-fade.ts).
  interface Window { __breezrFade?: ColourFade }
}

(() => {
  // The bundle is injected on every dom-ready; a reload starts from a fresh document, an SPA navigation does not.
  if (document.getElementById('breezr-settings-host')) return;
  const host = document.createElement('div');
  host.id = 'breezr-settings-host';
  document.body.append(host);
  const fade = createColourFade();
  window.__breezrFade = fade;
  // The calm mode reads the saved settings: from the first snapshot, then from each save.
  let calm: CalmSettings | null = null;
  let lyricsPage: { refresh(): void } | null = null;
  let lrclib = false;
  let lyricsSource: { changed(): void } | null = null;
  const modal = createModal(host, {
    onSaved: (config) => {
      calm = { calm: config.lyrics_calm, hide: config.lyrics_calm_hide };
      lyricsPage?.refresh();
      if (lrclib !== config.lyrics_lrclib) {
        lrclib = config.lyrics_lrclib;
        lyricsSource?.changed();
      }
    },
  });

  // Keep Deezer's own shortcuts (space = play/pause…) from firing while typing in the modal.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    host.addEventListener(type, (event) => {
      if (modal.isOpen()) event.stopPropagation();
    });
  }

  // Focus can leave the modal (a click on a disabled field or on the panel background lands on <body>).
  // Keys typed then must not reach Deezer's shortcuts either: Escape still cancels, Tab brings focus back.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    window.addEventListener(type, (event) => {
      if (!modal.isOpen() || event.composedPath().includes(host)) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      if (type !== 'keydown') return;
      if (event.key === 'Escape') modal.cancel();
      else if (event.key === 'Tab') modal.focusFirst();
    }, true);
  }

  bridge().settings.onOpen(() => {
    void modal.open();
  });

  void bridge().settings.get().then((snapshot) => {
    const t = createTranslator(snapshot.locale, snapshot.messages, snapshot.fallback);
    calm = { calm: snapshot.config.lyrics_calm, hide: snapshot.config.lyrics_calm_hide };
    lyricsPage = startLyricsPage(() => calm!, fade);
    lrclib = snapshot.config.lyrics_lrclib;
    lyricsSource = startLyricsSource({
      enabled: () => lrclib,
      api: bridge().lyrics,
      labels: {
        change: t('lyrics.change'), searching: t('lyrics.changeSearching'), none: t('lyrics.changeNone'), failed: t('lyrics.changeFailed'),
        version: (number) => t('lyrics.changeVersion', { number }), credit: t('web.lyricsBy'), switched: t('lyrics.switched'),
      },
    });
    startTopbarButtons(() => { void modal.open(); }, {
      back: t('nav.back'), forward: t('nav.forward'), settings: t('settings.openButton'),
    });
    const hour = (at: number) => new Intl.DateTimeFormat(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' }).format(at);
    startLyricsShareButton(() => bridge().live.share(), { share: t('lyrics.share'), copied: t('lyrics.shareCopied') }, {
      read: async () => {
        const { viewers, music, video } = await bridge().live.viewers();
        return { count: viewers, video, resetAt: music?.resetAt ?? null };
      },
      describe: (count) => t('settings.general.liveViewers', { count }),
      describeNoMusic: (video, resetAt) => (video === 'limit' && resetAt
        ? t('lyrics.noMusicLimit', { time: hour(resetAt) }) : t('lyrics.noMusic')),
    });
  });
})();
