import { describe, expect, test } from 'bun:test';
import { sharePlan } from '../src/shared/share-place';

describe('sharePlan', () => {
  test('puts the button in the header of the lyrics', () => {
    expect(sharePlan({ now: 'none', queue: false, header: true })).toBe('header');
  });

  test('the queue shows in the same view: no button there', () => {
    expect(sharePlan({ now: 'none', queue: true, header: false })).toBe('keep');
    expect(sharePlan({ now: 'loose', queue: true, header: false })).toBe('remove');
  });

  test('from the queue to the lyrics, a loose button moves into the header', () => {
    expect(sharePlan({ now: 'loose', queue: false, header: true })).toBe('header');
  });

  test('stays reachable when Deezer has no header we know', () => {
    expect(sharePlan({ now: 'none', queue: false, header: false })).toBe('loose');
    expect(sharePlan({ now: 'loose', queue: false, header: false })).toBe('keep');
  });

  test('while Deezer is still drawing the view, waits for the header instead of using the fallback', () => {
    expect(sharePlan({ now: 'none', queue: false, header: false, drawing: true })).toBe('keep');
    expect(sharePlan({ now: 'none', queue: false, header: true, drawing: true })).toBe('header');
  });

  test('leaves a button already in the header alone', () => {
    expect(sharePlan({ now: 'header', queue: false, header: true })).toBe('keep');
  });
});
