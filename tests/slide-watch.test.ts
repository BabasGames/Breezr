import { describe, expect, test } from 'bun:test';
import { createSlideWatch } from '../src/shared/slide-watch';

/** Feeds the inline transforms Deezer writes while its lyrics view slides; returns what was reported. */
function slide(...transforms: string[]) {
  const seen: string[] = [];
  const watch = createSlideWatch((direction) => seen.push(direction));
  for (const transform of transforms) watch.moved(transform);
  return seen;
}

describe('slide watch', () => {
  test('opening: the view comes up from the bottom, then rests', () => {
    expect(slide('translateY(100%)', 'translateY(60%)', 'translateY(3%) translateZ(0px)', 'none')).toEqual(['up']);
  });

  test('closing is reported on the first step down, not once the view is gone', () => {
    expect(slide('none', 'translateY(0.4%)', 'translateY(12%)', 'translateY(100%)')).toEqual(['down']);
  });

  test('reopened while closing: up again', () => {
    expect(slide('none', 'translateY(10%)', 'translateY(40%)', 'translateY(20%)', 'none')).toEqual(['down', 'up']);
  });

  test('a resting view, or a transform that is not a slide, reports nothing', () => {
    expect(slide('none', 'none', '', 'translateY(0%)', 'scale(1.1)')).toEqual([]);
  });
});
