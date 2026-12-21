import { describe, expect, test } from 'bun:test';
import { centredPair } from '../src/shared/centred-pair';

const sizes = { column: 1000, first: 160, second: 180, gap: 12 };
const both = { shift: -96, left: 496 };

describe('centredPair', () => {
  test('the two buttons are centred together', () => {
    const { shift, left } = centredPair({ ...sizes, firstShown: true, secondShown: true });
    // Deezer centres its own button: 420 to 580 before the shift.
    expect(420 + shift).toBe(324);
    expect(left + 180).toBe(1000 - 324);
    expect({ shift, left }).toEqual(both);
  });

  test('both hidden, nothing moves: they come back where they were', () => {
    expect(centredPair({ ...sizes, firstShown: false, secondShown: false })).toEqual(both);
  });

  test('the one left goes to the middle, the hidden one stays in its place', () => {
    expect(centredPair({ ...sizes, firstShown: false, secondShown: true })).toEqual({ shift: -96, left: 410 });
    expect(centredPair({ ...sizes, firstShown: true, secondShown: false })).toEqual({ shift: 0, left: 496 });
  });

  test('without a translation button, ours is in the middle', () => {
    for (const secondShown of [true, false]) expect(centredPair({ ...sizes, first: 0, firstShown: false, secondShown }).left).toBe(410);
  });
});
