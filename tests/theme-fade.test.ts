import { describe, expect, test } from 'bun:test';
import { swapWithFade } from '../src/main/theme-fade';

/** A fake page: records the scripts it runs and answers the fade start like Chromium would. */
function page(startAnswer: boolean | Error) {
  const log: string[] = [];
  const run = async (js: string) => {
    if (js.includes('startViewTransition')) {
      log.push('start');
      if (startAnswer instanceof Error) throw startAnswer;
      return startAnswer;
    }
    log.push('end');
    return undefined;
  };
  return { log, run };
}

describe('swapWithFade', () => {
  test('the old page is captured before the swap, the new one after', async () => {
    const { log, run } = page(true);
    await swapWithFade(run, async () => { log.push('swap'); });
    expect(log).toEqual(['start', 'swap', 'end']);
  });

  test('no fade available (reduced motion, hidden page): only the swap', async () => {
    const { log, run } = page(false);
    await swapWithFade(run, async () => { log.push('swap'); });
    expect(log).toEqual(['start', 'swap']);
  });

  test('a page that cannot run the script still gets its colours', async () => {
    const { log, run } = page(new Error('destroyed'));
    await swapWithFade(run, async () => { log.push('swap'); });
    expect(log).toEqual(['start', 'swap']);
  });

  test('a failed swap still releases the page', async () => {
    const { log, run } = page(true);
    await expect(swapWithFade(run, async () => { throw new Error('css'); })).rejects.toThrow('css');
    expect(log).toEqual(['start', 'end']);
  });

  test('lyrics-only cover mode fades only while the lyrics view is open', async () => {
    const scripts: string[] = [];
    await swapWithFade(async (js) => { scripts.push(js); return false; }, async () => undefined, { lyricsOnly: true });
    expect(scripts[0]).toContain("classList.contains('breezr-lyrics-open')");
    scripts.length = 0;
    await swapWithFade(async (js) => { scripts.push(js); return false; }, async () => undefined);
    expect(scripts[0]).not.toContain('breezr-lyrics-open');
  });
});

