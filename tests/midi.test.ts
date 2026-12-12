import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readMidi, writeMidi } from '@/lib/playground/midi';
import { PIECES } from '@/lib/playground/pieces';
import type { Score } from '@/lib/playground/score';

const ok = (r: ReturnType<typeof readMidi>) => {
  if ('error' in r) throw new Error(r.error);
  return r;
};
// A file built byte by byte: header, then tracks given as raw event bytes (end of track added).
const file = (format: number, ppq: number, ...tracks: number[][]) => {
  const out: number[] = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, format, 0, tracks.length, (ppq >> 8) & 255, ppq & 255];
  for (const t of tracks) {
    const d = [...t, 0, 0xff, 0x2f, 0];
    out.push(0x4d, 0x54, 0x72, 0x6b, 0, 0, (d.length >> 8) & 255, d.length & 255, ...d);
  }
  return new Uint8Array(out);
};

describe('reading MIDI files', () => {
  it('round-trips every starter piece through write and read', () => {
    for (const p of PIECES) {
      const back = ok(readMidi(writeMidi(p.score), p.title)).score;
      expect(back.bpm).toBe(p.score.bpm);
      expect(back.meter).toEqual(p.score.meter);
      expect(back.notes.length).toBe(p.score.notes.length);
      const key = (s: Score) => s.notes.map((n) => `${n.midi}@${n.start.toFixed(3)}+${n.dur.toFixed(3)}`).sort();
      expect(key(back)).toEqual(key(p.score));
    }
  });

  it('reads running status, note-on with velocity 0 as off, and the tempo', () => {
    // 100 bpm = 600000 us; C4 then E4 one beat each with running status.
    const r = ok(readMidi(file(0, 96, [0, 0xff, 0x51, 3, 0x09, 0x27, 0xc0, 0, 0x90, 60, 90, 96, 60, 0, 0, 64, 90, 96, 64, 0])));
    expect(r.score.bpm).toBe(100);
    expect(r.score.notes.map((n) => [n.midi, n.start, n.dur])).toEqual([[60, 0, 1], [64, 1, 1]]);
  });

  it('splits a format 0 file by channel and skips the drums', () => {
    const r = ok(readMidi(file(0, 96, [0, 0xc0, 40, 0, 0xc1, 42, 0, 0x90, 76, 80, 0, 0x91, 48, 80, 0, 0x99, 36, 100, 96, 0x80, 76, 0, 0, 0x81, 48, 0, 0, 0x89, 36, 0])));
    expect(r.score.tracks.map((t) => t.instrument)).toEqual(['violin', 'cello']);
    expect(r.score.notes.map((n) => n.midi).sort()).toEqual([48, 76]);
  });

  it('splits one piano track that spans both clefs into right and left hand', () => {
    const r = ok(readMidi(file(1, 96, [0, 0x90, 72, 80, 0, 0x90, 43, 80, 96, 0x80, 72, 0, 0, 0x80, 43, 0])));
    expect(r.score.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
    expect(r.notes.join(' ')).toMatch(/middle C/);
  });

  it('refuses what it cannot read, in plain words, and never throws on damaged bytes', () => {
    expect(readMidi(new TextEncoder().encode('hello there, not midi'))).toEqual({ error: expect.stringMatching(/not a MIDI file/) });
    expect(readMidi(file(1, 0xe728, [0, 0x90, 60, 80, 96, 0x80, 60, 0]))).toEqual({ error: expect.stringMatching(/frames/) });
    expect(readMidi(file(1, 96, [0, 0x99, 36, 100, 96, 0x89, 36, 0]))).toEqual({ error: expect.stringMatching(/no notes/) });
    const good = writeMidi(PIECES[0].score);
    for (let cut = 14; cut < good.length; cut += 7) expect(() => readMidi(good.slice(0, cut))).not.toThrow();
    for (let k = 0; k < 200; k++) {
      const junk = good.slice();
      for (let j = 0; j < 12; j++) junk[14 + Math.floor(Math.random() * (junk.length - 14))] = Math.floor(Math.random() * 256);
      expect(() => readMidi(junk)).not.toThrow();
    }
  });

  it('reads a real public-domain file from the Mutopia Project (Für Elise, piece 931)', () => {
    const r = ok(readMidi(new Uint8Array(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid')), 'Für Elise'));
    expect(r.score.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
    const rh = r.score.notes.filter((n) => n.track === 0).sort((a, b) => a.start - b.start).slice(0, 9).map((n) => n.midi);
    // E5 D#5 E5 D#5 E5 B4 D5 C5 A4: the opening every learner knows.
    expect(rh).toEqual([76, 75, 76, 75, 76, 71, 74, 72, 69]);
    expect(r.score.meter).toEqual([3, 8]);
  });
});
