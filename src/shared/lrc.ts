export interface TimedLine { t: number; text: string }

// Far above any song (a long one is about 10 KB and 150 lines): LRCLIB's texts come from anyone.
const MAX_CHARS = 100_000;
const MAX_LINES = 2000;
const MAX_LINE_CHARS = 500;

/** LRC to timed lines: `[mm:ss.xx]` stamps (several per line allowed), `[ar:…]`-style tags dropped. Too long a text gives none. */
export function parseLrc(lrc: string): TimedLine[] {
  const lines: TimedLine[] = [];
  if (lrc.length > MAX_CHARS) return lines;
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (stamps.length === 0) continue;
    const text = raw.replace(/\[[^[\]]*\]/g, '').trim().slice(0, MAX_LINE_CHARS);
    for (const [, min, sec, frac = '0'] of stamps) {
      if (lines.length === MAX_LINES) break;
      const ms = Number(frac.padEnd(3, '0').slice(0, 3));
      lines.push({ t: Number(min) * 60_000 + Number(sec) * 1000 + ms, text });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}
