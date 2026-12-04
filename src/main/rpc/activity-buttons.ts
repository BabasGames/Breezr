export interface ActivityButton { label: string; url: string }

/**
 * English for everyone: Discord shows button labels as is to every viewer (it cannot pick a language per
 * viewer), and the people seeing a status are not necessarily speaking the user's interface language.
 */
const LISTEN_LABEL = 'Listen with me';

/** Only the live link, when shared: the status's title, artist and cover already open Deezer. */
export function activityButtons(liveUrl: string | undefined): ActivityButton[] | undefined {
  return liveUrl ? [{ label: LISTEN_LABEL, url: liveUrl }] : undefined;
}
