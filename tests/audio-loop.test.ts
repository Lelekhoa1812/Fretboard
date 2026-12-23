import { describe, expect, it } from 'vitest';
import { clock, moveLoop } from '@/lib/audio/loop';

describe('looping a recording', () => {
  const all = { from: 0, to: 60 };
  it('moves one end at a time', () => {
    expect(moveLoop(all, 'from', 12, 60)).toEqual({ from: 12, to: 60 });
    expect(moveLoop({ from: 12, to: 60 }, 'to', 20, 60)).toEqual({ from: 12, to: 20 });
  });
  it('never leaves a loop shorter than a second or outside the file', () => {
    expect(moveLoop({ from: 0, to: 10 }, 'from', 30, 60)).toEqual({ from: 30, to: 60 });
    expect(moveLoop({ from: 20, to: 40 }, 'to', 5, 60)).toEqual({ from: 0, to: 5 });
    expect(moveLoop(all, 'from', 99, 60)).toEqual({ from: 59, to: 60 });
    expect(moveLoop(all, 'to', -3, 60)).toEqual({ from: 0, to: 1 });
  });
  it('writes times as minutes and seconds', () => {
    expect(clock(0)).toBe('0:00.0');
    expect(clock(65.34)).toBe('1:05.3');
    expect(clock(59.99)).toBe('1:00.0');
    expect(clock(NaN)).toBe('0:00.0');
  });
});
