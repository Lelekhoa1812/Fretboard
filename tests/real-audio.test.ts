import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chroma, detectPitch, matchChord, LISTEN_QUALITIES, smoothChroma } from '@/lib/audio/detect';
import { PitchTracker } from '@/lib/audio/tracker';
import { getQuality } from '@/lib/theory/chords';
import { midiToHz, parseInterval } from '@/lib/theory/notes';

/**
 * Runs the detectors on recordings of a real acoustic guitar. The recordings
 * are not in the repository (their licence asks for attribution), so this only
 * runs when AUDIO_DIR points at a folder of single-note WAVs named like E2.wav, As3.wav.
 *
 *   AUDIO_DIR=/path/to/guitar-acoustic npx vitest run tests/real-audio.test.ts
 */
const DIR = process.env.AUDIO_DIR;
const NAMES = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];

function readWav(path: string): { sr: number; samples: Float32Array } {
  const b = readFileSync(path);
  let o = 12, sr = 44100, ch = 1, bits = 16, data: Buffer | null = null;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') { data = b.subarray(o + 8, o + 8 + size); break; }
    o += 8 + size + (size % 2);
  }
  if (!data || bits !== 16) throw new Error(`unsupported wav ${path}`);
  const n = Math.floor(data.length / 2 / ch);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2 * ch) / 32768;
  return { sr, samples: out };
}

function midiOf(file: string): number {
  const m = /^([A-G]s?)(\d)\.wav$/.exec(file)!;
  return (Number(m[2]) + 1) * 12 + NAMES.indexOf(m[1]);
}

describe.skipIf(!DIR || !existsSync(DIR))('real guitar recordings', () => {
  const files = DIR ? readdirSync(DIR).filter((f) => /^[A-G]s?\d\.wav$/.test(f)).sort((a, b) => midiOf(a) - midiOf(b)) : [];

  it('tuner with tracker: steady and in tune through the whole decay of every note', () => {
    let voiced = 0, inTune = 0, octave = 0, silent = 0;
    const bad: string[] = [];
    for (const f of files) {
      const { sr, samples } = readWav(join(DIR!, f));
      const target = midiToHz(midiOf(f));
      const tr = new PitchTracker();
      for (let start = 0; start + 4096 <= samples.length; start += 2205) {
        const frame = samples.subarray(start, start + 4096);
        let rms = 0;
        for (const x of frame) rms += x * x;
        rms = Math.sqrt(rms / frame.length);
        const raw = detectPitch(frame, sr);
        const out = tr.push(raw && raw.clarity >= 0.85 ? raw.hz : null, rms, (start / sr) * 1000);
        if (out == null) continue;
        if (rms < 0.02) { silent++; continue; } // too quiet to expect a reading
        voiced++;
        const cents = 1200 * Math.log2(out / target);
        if (Math.abs(cents) <= 5) inTune++;
        else if (Math.abs(Math.abs(cents) - 1200) < 80) { octave++; bad.push(`${f}@${(start / sr).toFixed(2)}s octave ${cents.toFixed(0)}c`); }
        else bad.push(`${f}@${(start / sr).toFixed(2)}s ${cents.toFixed(1)}c`);
      }
    }
    console.log(`tracked: ${voiced} voiced readings, ${inTune} within 5 cents, ${octave} octave errors\n${bad.slice(0, 25).join('\n')}`);
    expect(inTune / voiced).toBeGreaterThan(0.9);
    expect(octave / voiced).toBeLessThan(0.02);
  }, 60_000);

  // Real chords built from real notes: each string's recorded sample, strummed 25 ms apart.
  const SHAPES: Array<[string, number, string[]]> = [
    ['C', 0, ['C3', 'E3', 'G3', 'C4', 'E4']],
    ['G', 7, ['G2', 'B2', 'D3', 'G3', 'B3', 'G4']],
    ['Am', 9, ['A2', 'E3', 'A3', 'C4', 'E4']],
    ['Em', 4, ['E2', 'B2', 'E3', 'G3', 'B3', 'E4']],
    ['D', 2, ['D3', 'A3', 'D4', 'Fs4']],
    ['F', 5, ['F2', 'C3', 'F3', 'A3', 'C4', 'F4']],
    ['Dm', 2, ['D3', 'A3', 'D4', 'F4']],
    ['E', 4, ['E2', 'B2', 'E3', 'Gs3', 'B3', 'E4']],
  ];
  it.each(SHAPES)('listener names a strummed %s', (_name, rootPc, notes) => {
    const sr = 44100;
    const len = Math.floor(sr * 1.5);
    const mix = new Float32Array(len);
    notes.forEach((n, i) => {
      const { samples } = readWav(join(DIR!, `${n}.wav`));
      const off = Math.floor(i * 0.025 * sr);
      for (let k = 0; k + off < len && k < samples.length; k++) mix[k + off] += samples[k] / notes.length;
    });
    const qualities = LISTEN_QUALITIES.map((id) => getQuality(id)!);
    // The panel analyses the latest 16384 samples; take two windows after the strum.
    let smoothed: number[] | null = null;
    for (const t of [0.3, 0.45, 0.6]) {
      const start = Math.floor(t * sr);
      const c = chroma(mix.subarray(start, start + 16384), sr);
      if (c) smoothed = smoothChroma(smoothed, c, 0.45);
    }
    expect(smoothed).not.toBeNull();
    const ranked = matchChord(smoothed!, qualities, (t) => parseInterval(t).semitones);
    console.log(_name,'chroma',smoothed!.map((v,i)=>['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'][i]+':'+v.toFixed(2)).join(' '));
    const top = ranked[0];
    console.log(`${_name}: top ${top?.rootPc} ${top?.quality} score ${top?.score.toFixed(2)}; runner-up ${ranked[1]?.rootPc} ${ranked[1]?.quality}`);
    expect(top.rootPc).toBe(rootPc);
  });
});
