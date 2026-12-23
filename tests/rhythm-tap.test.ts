import { describe, expect, it } from 'vitest';
import { BEATS, makeRhythm, scoreTaps } from '@/lib/practice/rhythm';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('tap the rhythm', () => {
  it('makes two bars that start on the beat and stay inside them', () => {
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let s = 1; s < 200; s++) {
        const r = makeRhythm(level, seeded(s));
        expect(r[0]).toBe(0);
        expect(r).toEqual([...new Set(r)].sort((a, b) => a - b));
        expect(r[r.length - 1]).toBeLessThan(BEATS);
      }
    expect(makeRhythm('easy', seeded(5)).every(Number.isInteger)).toBe(true);
  });
  const due = [1, 1.75, 2.5, 3.25];
  it('forgives a steady device lag and says how late it was', () => {
    expect(scoreTaps(due, due.map((t) => t + 0.12))).toMatchObject({ hit: 4, extra: 0, offsetMs: 120 });
  });
  it('does not forgive a lag too long to be the device', () => {
    expect(scoreTaps(due, due.map((t) => t + 0.34)).hit).toBe(0);
  });
  it('marks missed notes and counts extra taps', () => {
    const r = scoreTaps(due, [1, 2.5, 2.9, 3.25]);
    expect(r).toMatchObject({ hit: 3, extra: 1 });
    expect(r.heard).toEqual([true, false, true, true]);
    expect(scoreTaps(due, [])).toMatchObject({ hit: 0, offsetMs: null });
  });
});
