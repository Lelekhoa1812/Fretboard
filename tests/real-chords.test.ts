import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chroma, matchChord, LISTEN_QUALITIES, smoothChroma } from '@/lib/audio/detect';
import { getQuality } from '@/lib/theory/chords';
import { parseInterval } from '@/lib/theory/notes';

/** Chords built from recordings of a real acoustic guitar's individual notes, strummed. See real-audio.test.ts. */
const DIR = process.env.AUDIO_DIR;

function wav(path: string): Float32Array {
  const b = readFileSync(path);
  let o = 12;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4);
    const size = b.readUInt32LE(o + 4);
    if (id === 'data') {
      const n = size / 2;
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = b.readInt16LE(o + 8 + i * 2) / 32768;
      return out;
    }
    o += 8 + size + (size % 2);
  }
  throw new Error('no data');
}

// name, root pitch class, quality id, strings (low to high)
export const SHAPES: Array<[string, number, string, string[]]> = [
  ['C', 0, 'maj', ['C3', 'E3', 'G3', 'C4', 'E4']],
  ['G', 7, 'maj', ['G2', 'B2', 'D3', 'G3', 'B3', 'G4']],
  ['Am', 9, 'm', ['A2', 'E3', 'A3', 'C4', 'E4']],
  ['Em', 4, 'm', ['E2', 'B2', 'E3', 'G3', 'B3', 'E4']],
  ['D', 2, 'maj', ['D3', 'A3', 'D4', 'Fs4']],
  ['F', 5, 'maj', ['F2', 'C3', 'F3', 'A3', 'C4', 'F4']],
  ['Dm', 2, 'm', ['D3', 'A3', 'D4', 'F4']],
  ['E', 4, 'maj', ['E2', 'B2', 'E3', 'Gs3', 'B3', 'E4']],
  ['A', 9, 'maj', ['A2', 'E3', 'A3', 'Cs4', 'E4']],
  ['Bm', 11, 'm', ['B2', 'Fs3', 'B3', 'D4', 'Fs4']],
  ['G7', 7, '7', ['G2', 'B2', 'D3', 'G3', 'B3', 'F4']],
  ['C7', 0, '7', ['C3', 'E3', 'As3', 'C4', 'E4']],
  ['D7', 2, '7', ['D3', 'A3', 'C4', 'Fs4']],
  ['E7', 4, '7', ['E2', 'B2', 'D3', 'Gs3', 'B3', 'E4']],
  ['Em7', 4, 'm7', ['E2', 'B2', 'D3', 'G3', 'B3', 'E4']],
  ['Am7', 9, 'm7', ['A2', 'E3', 'G3', 'C4', 'E4']],
  ['Cmaj7', 0, 'maj7', ['C3', 'E3', 'G3', 'B3', 'E4']],
  ['Fmaj7', 5, 'maj7', ['F3', 'A3', 'C4', 'E4']],
  ['E5', 4, '5', ['E2', 'B2', 'E3']],
  ['A5', 9, '5', ['A2', 'E3', 'A3']],
  ['Dsus2', 2, 'sus2', ['D3', 'A3', 'D4', 'E4']],
  ['Asus4', 9, 'sus4', ['A2', 'E3', 'A3', 'D4', 'E4']],
];

const SR = 44100;
const QUALITIES = LISTEN_QUALITIES.map((id) => getQuality(id)!);

export function listen(notes: string[], strumMs: number, times: number[], opts?: Parameters<typeof matchChord>[3], suppress = process.env.SUPPRESS ? Number(process.env.SUPPRESS) : undefined) {
  const len = Math.floor(SR * 2);
  const mix = new Float32Array(len);
  notes.forEach((n, i) => {
    const s = wav(join(DIR!, `${n}.wav`));
    const off = Math.floor(i * (strumMs / 1000) * SR);
    for (let k = 0; k + off < len && k < s.length; k++) mix[k + off] += s[k] / notes.length;
  });
  let sm: number[] | null = null;
  for (const t of times) {
    const start = Math.floor(t * SR);
    const c = chroma(mix.subarray(start, start + 16384), SR, 1200, suppress);
    if (c) sm = smoothChroma(sm, c, 0.45);
  }
  if (!sm) return null;
  return matchChord(sm, QUALITIES, (t) => parseInterval(t).semitones, opts);
}

describe.skipIf(!DIR || !existsSync(DIR))('listener on real strummed chords', () => {
  it('names the root and quality', () => {
    let root = 0, exact = 0, top3 = 0;
    const misses: string[] = [];
    let total = 0;
    for (const [name, rootPc, q, notes] of SHAPES)
      for (const strum of [15, 35])
        for (const times of [[0.25, 0.4, 0.55], [0.5, 0.7, 0.9]]) {
          total++;
          const r = listen(notes, strum, times, process.env.DECAY ? { decay: Number(process.env.DECAY), penalty: process.env.PEN ? Number(process.env.PEN) : undefined, dyadPenalty: process.env.DYAD ? Number(process.env.DYAD) : undefined } : undefined);
          if (!r) { misses.push(`${name}: no chroma`); continue; }
          const top = r[0];
          if (top.rootPc === rootPc) root++;
          if (top.rootPc === rootPc && top.quality === q) exact++;
          if (r.slice(0, 3).some((x) => x.rootPc === rootPc && x.quality === q)) top3++;
          if (!(top.rootPc === rootPc && top.quality === q)) misses.push(`${name}@${strum}ms: got ${top.rootPc}${top.quality}`);
        }
    console.log(`root ${root}/${total}  exact ${exact}/${total}  in top 3 ${top3}/${total}\nmisses: ${[...new Set(misses.map((m) => m.split('@')[0] + ' ' + m.split(': ')[1]))].join(' | ')}`);
    expect(root / total).toBeGreaterThan(0.85);
    expect(top3 / total).toBeGreaterThan(0.85);
  });
});
