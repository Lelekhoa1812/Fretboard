import { describe, expect, it } from 'vitest';
import { hearsAll } from '@/lib/audio/check';
import { createAttackDetector, createOnsetDetector } from '@/lib/audio/onset';

describe('a note struck again while it rings', () => {
  it('hears a fresh stroke as a sudden rise, once', () => {
    const attacked = createAttackDetector();
    const levels = [0, 0.2, 0.25, 0.18, 0.12, 0.08, 0.06, 0.2, 0.3, 0.22];
    expect(levels.map((l) => attacked(l))).toEqual([false, true, false, false, false, false, false, true, false, false]);
  });
  it('ignores a rise too quiet to be playing', () => {
    const attacked = createAttackDetector();
    expect([0.001, 0.005, 0.015].map((l) => attacked(l))).toEqual([false, false, false]);
  });
  it('counts the same note again after a stroke, without any silence', () => {
    const d = createOnsetDetector();
    expect([d.push(64, 0), d.push(64, 0), d.push(64, 0)]).toEqual([null, 64, null]);
    d.rearm();
    expect([d.push(64, 0), d.push(64, 0), d.push(64, 0)]).toEqual([null, null, 64]);
  });
  it('does not count the old note again while a new one takes over', () => {
    const d = createOnsetDetector();
    d.push(64, 0);
    d.push(64, 0);
    d.rearm();
    expect([d.push(64, 0), d.push(64, 0), d.push(65, 0), d.push(65, 0)]).toEqual([null, null, null, 65]);
  });
});

describe('a chord the music is waiting for', () => {
  const chroma = (on: Record<number, number>, rest = 0.02) => Array.from({ length: 12 }, (_, i) => on[i] ?? rest);
  const cMajor = [48, 52, 55, 60];
  it('is heard when every note of it sounds', () => {
    expect(hearsAll(chroma({ 0: 1, 4: 0.6, 7: 0.7 }), cMajor)).toBe(true);
  });
  it('is not heard with a note missing, or a single note', () => {
    expect(hearsAll(chroma({ 0: 1, 7: 0.7 }), cMajor)).toBe(false);
    expect(hearsAll(chroma({ 0: 1 }), cMajor)).toBe(false);
  });
  it('is not taken from noise that fills every note', () => {
    expect(hearsAll(chroma({ 0: 0.9, 4: 0.8, 7: 0.85 }, 0.7), cMajor)).toBe(false);
  });
});
