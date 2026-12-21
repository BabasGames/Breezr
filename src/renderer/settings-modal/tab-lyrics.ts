import { h } from './dom';
import type { ModalContext } from './modal';
import { createUi } from './ui';
import { CALM_BUTTONS, type CalmButton } from '../../shared/config-schema';

const HIDE_LABELS: Record<CalmButton, string> = {
  share: 'settings.lyrics.hide.share',
  viewers: 'settings.lyrics.hide.viewers',
  no_music: 'settings.lyrics.hide.noMusic',
  close: 'settings.lyrics.hide.close',
  report: 'settings.lyrics.hide.report',
  translate: 'settings.lyrics.hide.translate',
  source: 'lyrics.change',
};

/** Deezer's full-screen lyrics view: where the lyrics come from, the calm mode and which buttons it hides. */
export function renderLyrics(ctx: ModalContext): HTMLElement {
  const { t } = ctx;
  const { section, setting, toggle } = createUi(t);
  const calm = ctx.draft.lyrics_calm;
  return h('div', {},
    section(t('settings.lyrics.section.source'),
      setting({ label: t('settings.lyrics.lrclib'), id: 'lyrics-lrclib', help: t('settings.lyrics.lrclibHelp') },
        toggle('lyrics-lrclib', ctx.draft.lyrics_lrclib, (lyrics_lrclib) => ctx.update({ ...ctx.draft, lyrics_lrclib })))),
    section(t('settings.lyrics.section.calm'),
      setting({ label: t('settings.lyrics.calm'), id: 'lyrics-calm', help: t('settings.lyrics.calmHelp') },
        toggle('lyrics-calm', calm, (lyrics_calm) => ctx.update({ ...ctx.draft, lyrics_calm }))),
      // The list only matters once the mode is on: hidden otherwise, to keep the tab short.
      ...(calm ? CALM_BUTTONS.filter((b) => b !== 'source' || ctx.draft.lyrics_lrclib).map((button) =>
        setting({ label: t(HIDE_LABELS[button]), id: `lyrics-calm-${button}` },
          toggle(`lyrics-calm-${button}`, ctx.draft.lyrics_calm_hide[button], (on) =>
            ctx.update({ ...ctx.draft, lyrics_calm_hide: { ...ctx.draft.lyrics_calm_hide, [button]: on } })))) : [])),
  );
}
