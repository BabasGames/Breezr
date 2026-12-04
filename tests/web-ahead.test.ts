import { describe, expect, test } from 'bun:test';
import { createAhead } from '../web/src/ahead';

describe('answers fetched ahead', () => {
  test('prepared once, then used without asking again', async () => {
    const asked: string[] = [];
    const ahead = createAhead(async (id) => { asked.push(id); return `video ${id}`; });
    ahead.prepare('2');
    ahead.prepare('2');
    expect(await ahead.take('2')).toBe('video 2');
    expect(asked).toEqual(['2']);
  });
  test('another track than the prepared one is asked for', async () => {
    const asked: string[] = [];
    const ahead = createAhead(async (id) => { asked.push(id); return id; });
    ahead.prepare('2');
    expect(await ahead.take('3')).toBe('3');
    expect(asked).toEqual(['2', '3']);
  });
  test('a failed preparation is tried again when the track starts, not before', async () => {
    let calls = 0;
    const ahead = createAhead(async () => (++calls === 1 ? null : 'ok'));
    ahead.prepare('2');
    await Promise.resolve();
    ahead.prepare('2');
    expect(calls).toBe(1);
    expect(await ahead.take('2')).toBe('ok');
  });
});
