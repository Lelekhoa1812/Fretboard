import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chroma, detectPitch, LISTEN_QUALITIES, matchChord, nearestNote, smoothChroma } from '@/lib/audio/detect';
import { renderPluck } from '@/lib/audio/synth';
import { chordOnPc, getQuality } from '@/lib/theory/chords';
import { midiToHz, parseInterval, parseNote, pc } from '@/lib/theory/notes';

const SR = 44100;

function tone(hz: number, seconds = 0.2, harmonics = [1, 0.5, 0.33, 0.25]) {
  const n = Math.floor(SR * seconds);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    harmonics.forEach((a, h) => (s += a * Math.sin((2 * Math.PI * hz * (h + 1) * i) / SR)));
    out[i] = s * 0.2;
  }
  return out;
}

function mix(...xs: Float32Array[]) {
  const n = Math.min(...xs.map((x) => x.length));
  const out = new Float32Array(n);
  for (const x of xs) for (let i = 0; i < n; i++) out[i] += x[i] / xs.length;
  return out;
}

describe('pitch detection (YIN)', () => {
  it.each([
    ['low E', 82.41],
    ['A string', 110],
    ['D string', 146.83],
    ['G string', 196],
    ['B string', 246.94],
    ['high E', 329.63],
    ['bass low E', 41.2],
  ])('finds %s within 3 cents', (_, hz) => {
    const r = detectPitch(tone(hz, 0.12).subarray(0, 4096), SR)!;
    expect(r).not.toBeNull();
    const cents = 1200 * Math.log2(r.hz / hz);
    expect(Math.abs(cents)).toBeLessThan(3);
    expect(r.clarity).toBeGreaterThan(0.8);
  });

  it('reads a slightly flat string as flat', () => {
    const hz = 110 * Math.pow(2, -12 / 1200);
    const r = detectPitch(tone(hz, 0.12).subarray(0, 4096), SR)!;
    const n = nearestNote(r.hz);
    expect(n.midi).toBe(45);
    expect(n.cents).toBeGreaterThanOrEqual(-15);
    expect(n.cents).toBeLessThanOrEqual(-9);
  });

  it('tracks a plucked (Karplus-Strong) string', () => {
    const buf = renderPluck(SR, midiToHz(50), 0.5, 0.5);
    const r = detectPitch(buf.subarray(2000, 2000 + 4096), SR)!;
    expect(nearestNote(r.hz).midi).toBe(50);
  });

  it('returns null for silence and for noise', () => {
    expect(detectPitch(new Float32Array(4096), SR)).toBeNull();
    let seed = 7;
    const noise = new Float32Array(4096).map(() => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.4);
    expect(detectPitch(noise, SR)).toBeNull();
  });
});

describe('chord detection (chroma + templates)', () => {
  const qs = LISTEN_QUALITIES.map((id) => getQuality(id)!);
  /** Strums the notes as plucked strings, analyses four overlapping frames like the live listener. */
  const listen = (midis: number[]) => {
    const xs = midis.map((m) => renderPluck(SR, midiToHz(m), 0.8, 0.5));
    const n = Math.min(...xs.map((x) => x.length));
    const sig = new Float32Array(n);
    for (const x of xs) for (let i = 0; i < n; i++) sig[i] += x[i] / xs.length;
    let c: number[] | null = null;
    for (let f = 0; f < 4; f++) {
      const cc = chroma(sig.subarray(3000 + f * 3000, 3000 + f * 3000 + 16384), SR);
      if (cc) c = smoothChroma(c, cc, 0.5);
    }
    const best = matchChord(c!, qs, (t) => parseInterval(t).semitones, { bassPc: midis[0] % 12 })[0];
    return { symbol: chordOnPc(best.rootPc, getQuality(best.quality)!, 'flats').symbol, rootPc: best.rootPc };
  };

  // Seeded excitation noise so the test is repeatable.
  let seed = 1;
  beforeEach(() => {
    seed = 12345;
    vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  });
  afterEach(() => vi.restoreAllMocks());

  const SHAPES: [string, number[]][] = [
    ['C', [48, 52, 55, 60, 64]],
    ['Am', [45, 52, 57, 60, 64]],
    ['G', [43, 47, 50, 55, 59, 67]],
    ['Dm', [50, 57, 62, 65]],
    ['E7', [40, 47, 50, 56, 59, 64]],
    ['F', [41, 48, 53, 57, 60, 65]],
    ['Bm', [47, 54, 59, 62, 66]],
  ];

  it('names common open and barre shapes: root at least 95%, full name at least 80%', () => {
    let exact = 0;
    let roots = 0;
    let total = 0;
    for (const [name, midis] of SHAPES) {
      for (let r = 0; r < 20; r++) {
        const got = listen(midis);
        if (got.rootPc === parseChordRoot(name)) roots++;
        if (got.symbol === name) exact++;
        total++;
      }
    }
    expect(roots / total).toBeGreaterThanOrEqual(0.95);
    expect(exact / total).toBeGreaterThanOrEqual(0.8);
  });

  it('returns nothing on silence', () => expect(chroma(new Float32Array(16384), SR)).toBeNull());
});

function parseChordRoot(symbol: string) {
  return pc(parseNote(symbol.match(/^[A-G][#b]?/)![0])!);
}
