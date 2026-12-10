import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chroma, smoothChroma } from '@/lib/audio/detect';
import { judgeChord } from '@/lib/audio/check';
import { renderPluck } from '@/lib/audio/synth';
import { midiToHz } from '@/lib/theory/notes';

const SR = 44100;

/** A strummed chord from plucked-string synthesis, read the way the listener reads the mic. */
function frame(midis: number[], strumMs = 25) {
  const len = SR * 2;
  const mix = new Float32Array(len);
  midis.forEach((m, i) => {
    const s = renderPluck(SR, midiToHz(m), 2, 0.5);
    const off = Math.floor((i * strumMs * SR) / 1000);
    for (let k = 0; k + off < len && k < s.length; k++) mix[k + off] += s[k] / midis.length;
  });
  let sm: number[] | null = null;
  for (const t of [0.3, 0.4, 0.5, 0.6]) {
    const c = chroma(mix.subarray(Math.floor(t * SR), Math.floor(t * SR) + 16384), SR);
    if (c) sm = smoothChroma(sm, c, 0.45);
  }
  return sm!;
}

// Open and barre guitar voicings, low string to high (MIDI).
const C = [48, 52, 55, 60, 64];
const Am = [45, 52, 57, 60, 64];
const G = [43, 47, 50, 55, 59, 67];
const E = [40, 47, 52, 56, 59, 64];
const Em = [40, 47, 52, 55, 59, 64];
const D = [50, 57, 62, 66];
const Dm = [50, 57, 62, 65];
const F = [41, 48, 53, 57, 60, 65];
const G7 = [43, 47, 50, 55, 59, 65];

let seed = 1;
beforeEach(() => {
  seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});

describe('chord check', () => {
  it.each([
    ['C', C], ['Am', Am], ['G', G], ['E', E], ['Em', Em], ['D', D], ['Dm', Dm], ['F', F], ['G7', G7],
  ])('accepts a correct %s', (sym, midis) => {
    expect(judgeChord(frame(midis as number[]), sym as string).kind).toBe('match');
  });

  it('accepts a triad when a seventh was asked, and a power chord for its triad', () => {
    expect(judgeChord(frame(G), 'G7').kind).toBe('match');
    expect(judgeChord(frame([40, 47, 52]), 'E').kind).toBe('match');
  });

  it('spots major played for minor, with a hint about the third', () => {
    const v = judgeChord(frame(E), 'Em');
    expect(v.kind).toBe('root');
    if (v.kind === 'root') {
      expect(v.hint).toMatch(/3rd/);
      expect(v.notes).toEqual({ heard: 'G♯', wanted: 'G' });
    }
    expect(judgeChord(frame(D), 'Dm').kind).not.toBe('match');
  });

  it('names a different chord when the root is wrong', () => {
    const v = judgeChord(frame(C), 'G');
    expect(v).toMatchObject({ kind: 'other' });
    if (v.kind === 'other') expect(v.heard).toMatch(/^C/);
    expect(judgeChord(frame(Am), 'D').kind).toBe('other');
  });

  it('says it cannot tell from silence or noise', () => {
    expect(judgeChord(new Array(12).fill(1 / Math.sqrt(12)), 'C').kind).toBe('unclear');
  });

  it('richer chords are checked as the nearest chord the listener knows', () => {
    expect(judgeChord(frame(G7), 'G9').kind).toBe('match');
    expect(judgeChord(frame([45, 52, 55, 60, 64]), 'Am7').kind).toBe('match');
  });
});

describe('chord check across many strums', () => {
  it('accepts right chords and rejects wrong ones at least 9 times in 10', () => {
    const cases: Array<[string, number[], 'match' | 'root' | 'other']> = [
      ['C', C, 'match'], ['G', G, 'match'], ['Am', Am, 'match'], ['Em', Em, 'match'], ['D', D, 'match'], ['F', F, 'match'], ['G7', G7, 'match'],
      ['Em', E, 'root'], ['Dm', D, 'root'], ['G', C, 'other'], ['D', Am, 'other'],
    ];
    const misses: string[] = [];
    let n = 0;
    for (let s = 1; s <= 12; s++)
      for (const [sym, midis, want] of cases) {
        seed = s * 7919;
        n++;
        const v = judgeChord(frame(midis), sym);
        if (v.kind !== want) misses.push(`${sym} (seed ${s}): ${JSON.stringify(v)}`);
      }
    // Synthetic plucks carry a strong 5th harmonic, which makes a minor chord's root sound its own major 3rd:
    // a harsher test than a real guitar. Wrongly passing a mistake is worse than asking for one more strum.
    const falsePass = misses.filter((m) => m.includes('"match"'));
    expect(falsePass.length / n, falsePass.join('\n')).toBeLessThanOrEqual(0.03);
    expect(misses.length / n, misses.join('\n')).toBeLessThanOrEqual(0.08);
  });
});
