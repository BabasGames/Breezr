import { expect, test } from 'bun:test';
import { centredPair } from '../src/shared/centred-pair';

test('the two buttons are centred together', () => {
  const { shift, left } = centredPair({ column: 1000, first: 160, second: 180, gap: 12 });
  // Deezer centres its own button: 420 to 580 before the shift.
  expect(420 + shift).toBe(324);
  expect(left).toBe(496);
  expect(left + 180).toBe(1000 - 324);
});

test('alone, each one is centred', () => {
  expect(centredPair({ column: 1000, first: 0, second: 180, gap: 12 }).left).toBe(410);
  expect(centredPair({ column: 1000, first: 160, second: 0, gap: 12 }).shift).toBe(0);
});
