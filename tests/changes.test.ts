import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chroma, smoothChroma } from '@/lib/audio/detect';
import { ChangeCounter } from '@/lib/audio/changes';
import { renderPluck } from '@/lib/audio/synth';
import { midiToHz } from '@/lib/theory/notes';

const SR = 44100;
let seed = 1;
beforeEach(() => {
  seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});

const G = [43, 47, 50, 55, 59, 67];
const Em = [40, 47, 52, 55, 59, 64];
const C = [48, 52, 55, 60, 64];
const D = [50, 57, 62, 66];

/** A performance: each chord strummed for `secs`, with `gap` seconds of silence between (the change). */
function perform(seq: number[][], secs = 1.2, gap = 0.15) {
  const len = Math.floor(SR * seq.length * (secs + gap));
  const out = new Float32Array(len);
  seq.forEach((midis, n) => {
    const at = Math.floor(n * (secs + gap) * SR);
    midis.forEach((m, i) => {
      const s = renderPluck(SR, midiToHz(m), secs, 0.5);
      const off = at + Math.floor(i * 0.02 * SR);
      for (let k = 0; k < s.length && off + k < len; k++) out[off + k] += s[k] / midis.length;
    });
  });
  return out;
}

/** Run the counter over a performance the way the app does: a 16k window every 90 ms. */
function count(audio: Float32Array, chords: [string, string]) {
  const c = new ChangeCounter(chords);
  let sm: number[] | null = null;
  for (let t = 16384; t < audio.length; t += Math.floor(0.09 * SR)) {
    const frame = chroma(audio.subarray(t - 16384, t), SR);
    sm = frame ? smoothChroma(sm, frame, 0.45) : null;
    c.push(sm, (t / SR) * 1000);
  }
  return c.count;
}

describe('one-minute changes counter', () => {
  it('counts each arrival at the other chord, not the first chord', () => {
    expect(count(perform([G, Em, G, Em, G]), ['G', 'Em'])).toBe(4);
    expect(count(perform([C, D, C, D]), ['C', 'D'])).toBe(3);
  });

  it('does not count when the same chord is strummed again', () => {
    expect(count(perform([G, G, G, Em]), ['G', 'Em'])).toBe(1);
  });

  it('does not count a wrong chord as a change', () => {
    expect(count(perform([G, C, C, Em]), ['G', 'Em'])).toBe(1);
  });

  it('waits for the first chord before counting', () => {
    expect(count(perform([Em, G, Em]), ['G', 'Em'])).toBe(1);
  });

  it('keeps up with fast changes', () => {
    expect(count(perform([G, Em, G, Em, G, Em, G], 0.6, 0.08), ['G', 'Em'])).toBeGreaterThanOrEqual(5);
  });
});
