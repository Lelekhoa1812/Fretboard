import { describe, expect, it } from 'vitest';
import { clockReducer, mmss, startClock } from '@/lib/practice/session';

describe('practice session clock', () => {
  const mins = [2, 1, 3];
  const r = clockReducer(mins);
  it('does not count time while paused', () => {
    let s = startClock(mins);
    s = r(s, { type: 'tick', seconds: 30 });
    expect(s.left).toBe(120);
    s = r(s, { type: 'start' });
    s = r(s, { type: 'tick', seconds: 30 });
    expect(s).toMatchObject({ idx: 0, left: 90 });
    expect(s.spent[0]).toBe(30);
  });
  it('moves to the next block when time runs out and finishes at the end', () => {
    let s = r(startClock(mins), { type: 'start' });
    s = r(s, { type: 'tick', seconds: 200 });
    expect(s).toMatchObject({ idx: 1, left: 60, running: true });
    expect(s.spent).toEqual([120, 0, 0]);
    s = r(s, { type: 'next' });
    s = r(s, { type: 'tick', seconds: 500 });
    expect(s).toMatchObject({ done: true, running: false });
    expect(s.spent).toEqual([120, 0, 180]);
  });
  it('skips, goes back and adds time', () => {
    let s = r(startClock(mins), { type: 'next' });
    expect(s).toMatchObject({ idx: 1, left: 60 });
    s = r(s, { type: 'extend', seconds: 60 });
    expect(s.left).toBe(120);
    s = r(s, { type: 'back' });
    expect(s).toMatchObject({ idx: 0, left: 120 });
    s = r(r(r(s, { type: 'next' }), { type: 'next' }), { type: 'next' });
    expect(s.done).toBe(true);
    expect(r(s, { type: 'back' })).toMatchObject({ done: false, idx: 2 });
  });
  it('formats time', () => {
    expect(mmss(125)).toBe('2:05');
    expect(mmss(0.2)).toBe('0:01');
    expect(mmss(-3)).toBe('0:00');
  });
});
