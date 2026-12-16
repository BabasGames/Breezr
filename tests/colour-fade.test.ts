import { describe, expect, test } from 'bun:test';
import { fadeFrames } from '../src/renderer/settings-modal/colour-fade';

describe('fadeFrames', () => {
  test('only the colours that change are animated', () => {
    expect(fadeFrames({ background: 'rgb(0, 0, 0)', text: 'rgb(255, 255, 255)' }, { background: 'rgb(9, 9, 9)', text: 'rgb(255, 255, 255)' }))
      .toEqual([{ backgroundColor: 'rgb(0, 0, 0)' }, { backgroundColor: 'rgb(9, 9, 9)' }]);
    expect(fadeFrames({ background: null, text: 'rgb(1, 1, 1)' }, { background: null, text: 'rgb(2, 2, 2)' }))
      .toEqual([{ color: 'rgb(1, 1, 1)' }, { color: 'rgb(2, 2, 2)' }]);
  });

  test('nothing changed: no animation', () => {
    expect(fadeFrames({ background: 'rgb(0, 0, 0)', text: null }, { background: 'rgb(0, 0, 0)', text: null })).toBeNull();
  });
});
