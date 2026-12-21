import type { BreezrConfig } from './config-schema';
import type { LocaleCode, Messages } from './i18n';
import type { ThemeConfig } from './theme-model';
import type { SourceUpdate } from './palette';
import type { AltChoice, AltTrack, AltVersion } from './alt-lyrics';

export type SourceMessage = SourceUpdate & { forSource: string };

export interface SettingsSnapshot {
  config: BreezrConfig;
  locale: LocaleCode;
  dir: 'ltr' | 'rtl';
  messages: Messages;
  fallback: Messages;
  version: string;
  /** Palette and status of the saved source. */
  source: SourceMessage;
  /** Default palette paths, home shortened to ~ (placeholders of the path fields). */
  defaultPaths: { caelestia: string; pywal: string };
  /** The live link, when enabled. */
  liveUrl: string | null;
}

export interface BreezrBridge {
  settings: {
    get(): Promise<SettingsSnapshot>;
    preview(theme: ThemeConfig): void;
    save(config: BreezrConfig): Promise<SettingsSnapshot>;
    cancel(): void;
    onOpen(callback: () => void): void;
    /** Palette/status of the source currently shown (saved or previewed), whenever it changes. */
    onSource(callback: (update: SourceMessage) => void): void;
  };
  live: {
    /** Turns the live link on if needed, copies it to the clipboard, returns it. */
    share(): Promise<{ url: string }>;
    /** Turns the live link on or off right away (off deletes it); returns the link, or null when off. */
    set(on: boolean): Promise<{ url: string | null }>;
    /**
     * How many pages follow the link right now; null when the link is off or the server unreachable. `music`: new
     * tracks that can still get YouTube music today, and when that starts again. `video`: the viewers got no music
     * for the track playing now ('none' found, or the day's 'limit').
     */
    viewers(): Promise<{
      viewers: number | null; music: { left: number; resetAt: number } | null; video: 'none' | 'limit' | null;
    }>;
    /** Replaces the link: the old one stops working. */
    renew(): Promise<{ url: string }>;
  };
  lyrics: {
    /** What the user picked for a track; null when nothing was. */
    choice(trackId: string): Promise<AltChoice | null>;
    /** LRCLIB's versions for a track; null when it could not be asked (or the setting is off). */
    versions(track: AltTrack): Promise<AltVersion[] | null>;
    /** Remembers the pick for this track. */
    choose(trackId: string, choice: AltChoice): Promise<void>;
  };
}
