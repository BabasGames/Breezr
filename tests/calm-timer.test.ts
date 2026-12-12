import { describe, expect, test } from 'bun:test';
import { createCalmTimer, holdsFocus } from '../src/shared/calm-timer';

function setup() {
  let t = 0;
  const timers: { at: number; fn: () => void; cancelled: boolean }[] = [];
  const changes: boolean[] = [];
  const timer = createCalmTimer({
    delayMs: 2500,
    now: () => t,
    schedule: (fn, ms) => {
      const entry = { at: t + ms, fn, cancelled: false };
      timers.push(entry);
      return () => { entry.cancelled = true; };
    },
    onChange: (calm) => changes.push(calm),
  });
  const advance = (ms: number) => {
    t += ms;
    for (const e of timers.filter((x) => !x.cancelled && x.at <= t)) {
      e.cancelled = true;
      e.fn();
    }
  };
  return { timer, advance, changes };
}

describe('calm timer', () => {
  test('opening starts visible', () => {
    const { timer, changes } = setup();
    timer.opened();
    expect(changes).toEqual([false]);
  });

  test('calm after 2.5 s still', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    advance(2499);
    expect(changes).toEqual([false]);
    advance(1);
    expect(changes).toEqual([false, true]);
  });

  test('a move shows the buttons again', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    advance(2500);
    timer.moved();
    expect(changes.at(-1)).toBe(false);
    advance(2000);
    timer.moved();
    advance(2000);
    expect(changes.at(-1)).toBe(false);
    advance(500);
    expect(changes.at(-1)).toBe(true);
  });

  test('never calm while the pointer is in the header', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    timer.pointerInHeader(true);
    advance(10_000);
    expect(changes.at(-1)).toBe(false);
    timer.pointerInHeader(false);
    advance(2500);
    expect(changes.at(-1)).toBe(true);
  });

  test('never calm while a header button has focus', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    advance(2500);
    timer.focusInHeader(true);
    expect(changes.at(-1)).toBe(false);
    advance(10_000);
    expect(changes.at(-1)).toBe(false);
    timer.focusInHeader(false);
    advance(2500);
    expect(changes.at(-1)).toBe(true);
  });

  test('closing stops the timer', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    timer.closed();
    advance(10_000);
    expect(changes).toEqual([false]);
  });

  test('moves do not repeat the same change', () => {
    const { timer, changes } = setup();
    timer.opened();
    timer.moved();
    timer.moved();
    expect(changes).toEqual([false]);
  });

  test('the pointer leaving the window over the header lets the buttons go', () => {
    const { timer, advance, changes } = setup();
    timer.opened();
    timer.pointerInHeader(true);
    timer.left();
    advance(2500);
    expect(changes.at(-1)).toBe(true);
  });
});

describe('holdsFocus', () => {
  const el = (focusVisible: boolean) => ({ matches: (selector: string) => selector === ':focus-visible' && focusVisible });
  test('keyboard focus holds the buttons, a mouse click does not', () => {
    expect(holdsFocus(el(true))).toBe(true);
    expect(holdsFocus(el(false))).toBe(false);
  });
});
