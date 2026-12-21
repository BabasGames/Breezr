export interface TimedLine { t: number; text: string }

/** LRC to timed lines: `[mm:ss.xx]` stamps (several per line allowed), `[ar:…]`-style tags dropped. */
export function parseLrc(lrc: string): TimedLine[] {
  const lines: TimedLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)];
    if (stamps.length === 0) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const [, min, sec, frac = '0'] of stamps) {
      const ms = Number(frac.padEnd(3, '0').slice(0, 3));
      lines.push({ t: Number(min) * 60_000 + Number(sec) * 1000 + ms, text });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}
