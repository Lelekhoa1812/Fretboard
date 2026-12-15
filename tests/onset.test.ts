import { describe, expect, it } from 'vitest';
import { createOnsetDetector } from '@/lib/audio/onset';

function run(frames: Array<[number | null, number?]>) {
  const d = createOnsetDetector();
  return frames.map(([m, c = 0]) => d.push(m, c));
}

describe('note onsets from pitch frames', () => {
  it('reports a note once, when it starts, after two frames agree', () => {
    expect(run([[60], [60], [60], [60]])).toEqual([null, 60, null, null]);
  });

  it('does not repeat a held note through a single flickering frame', () => {
    expect(run([[60], [60], [null], [60], [60], [60]])).toEqual([null, 60, null, null, null, null]);
  });

  it('counts the same note again after the sound has stopped', () => {
    expect(run([[60], [60], [null], [null], [null], [60], [60]])).toEqual([null, 60, null, null, null, null, 60]);
  });

  it('ignores a reading that is well out of tune', () => {
    expect(run([[60, 45], [60, 45], [60, 45]])).toEqual([null, null, null]);
  });

  it('reports a new note as soon as it is heard, and a return to the first note again', () => {
    expect(run([[60], [60], [62], [62], [60], [60]])).toEqual([null, 60, null, 62, null, 60]);
  });

  it('needs a fresh attack for a note that a single wrong frame interrupted', () => {
    expect(run([[60], [60], [61], [60], [60]])).toEqual([null, 60, null, null, null]);
  });

  it('can be reset between exercises', () => {
    const d = createOnsetDetector();
    d.push(64, 0);
    expect(d.push(64, 0)).toBe(64);
    d.reset();
    expect(d.push(64, 0)).toBeNull();
    expect(d.push(64, 0)).toBe(64);
  });
});
