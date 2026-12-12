import { describe, expect, it } from 'vitest';
import { chordPart, fingerFor, melodyPart, needsPart, partRange, PART_LEVELS } from '@/lib/music/parts';
import { getTuning } from '@/lib/theory/instruments';
import { mod12 } from '@/lib/theory/notes';

const POP = [{ chord: 'C' }, { chord: 'G' }, { chord: 'Am' }, { chord: 'F' }];
const opts = { title: 'Test', bpm: 90, meter: [4, 4] as [number, number] };
const pcsOf = (c: string) => ({ C: [0, 4, 7], G: [7, 11, 2], Am: [9, 0, 4], F: [5, 9, 0] })[c]!;

describe('instrument parts', () => {
  it('knows which instruments get a part instead of guitar shapes', () => {
    expect(['piano', 'violin', 'viola', 'cello', 'bass4', 'bass5'].every(needsPart)).toBe(true);
    expect(needsPart('guitar') || needsPart('ukulele')).toBe(false);
  });

  it('piano: two hands, chord tones only, right hand above left, at every level', () => {
    for (const lv of PART_LEVELS) {
      const s = chordPart(POP, 'piano', lv, opts);
      expect(s.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
      for (const n of s.notes) {
        const bar = Math.floor(n.start / 4);
        expect(pcsOf(POP[bar].chord), `${lv} bar ${bar} ${n.midi}`).toContain(mod12(n.midi));
      }
      const rh = s.notes.filter((n) => n.track === 0);
      const lh = s.notes.filter((n) => n.track === 1);
      expect(Math.min(...rh.map((n) => n.midi))).toBeGreaterThan(Math.max(...lh.map((n) => n.midi)) - 12);
      expect(Math.max(...s.notes.map((n) => n.start + n.dur))).toBe(16);
    }
    // Beginner left hand: one root a bar.
    expect(chordPart(POP, 'piano', 'beginner', opts).notes.filter((n) => n.track === 1).length).toBe(4);
  });

  it('piano right hand moves smoothly (C, G/B or G/D, ...)', () => {
    const s = chordPart(POP, 'piano', 'beginner', opts);
    const rh = [0, 4, 8, 12].map((b) => s.notes.filter((n) => n.track === 0 && n.start === b).map((n) => n.midi).sort((a, b) => a - b));
    for (let i = 1; i < rh.length; i++) expect(Math.abs(rh[i][0] - rh[i - 1][0])).toBeLessThanOrEqual(5);
  });

  it('bass: roots on the downbeat for beginners, a walking line for experts, all in range', () => {
    const b = chordPart(POP, 'bass4', 'beginner', opts);
    expect(b.notes.map((n) => mod12(n.midi))).toEqual([0, 7, 9, 5]);
    const w = chordPart(POP, 'bass4', 'expert', opts);
    expect(w.notes.length).toBe(16);
    const [lo, hi] = partRange('bass4');
    const t = getTuning('bass4', 'standard');
    for (const n of w.notes) {
      expect(n.midi).toBeGreaterThanOrEqual(lo);
      expect(n.midi).toBeLessThanOrEqual(hi);
      expect(t.strings[n.string!] + n.fret!).toBe(n.midi);
    }
  });

  it('violin, viola and cello: chord tones in first position, double stops on neighbouring strings', () => {
    for (const id of ['violin', 'viola', 'cello']) {
      const t = getTuning(id, 'standard');
      for (const lv of PART_LEVELS) {
        const s = chordPart(POP, id, lv, opts);
        const line = s.notes.filter((n) => n.track === 0);
        expect(line.length, `${id} ${lv}`).toBeGreaterThan(0);
        for (const n of line) {
          expect(pcsOf(POP[Math.floor(n.start / 4)].chord)).toContain(mod12(n.midi));
          expect(n.fret, `${id} ${lv} ${n.midi}`).toBeLessThanOrEqual(7);
          expect(t.strings[n.string!] + n.fret!).toBe(n.midi);
        }
        if (lv === 'advanced') {
          const at = new Map<number, number[]>();
          for (const n of line) at.set(n.start, [...(at.get(n.start) ?? []), n.string!]);
          for (const ss of at.values()) if (ss.length === 2) expect(Math.abs(ss[0] - ss[1])).toBe(1);
        }
        expect(s.tracks[1].name).toMatch(/Piano/);
      }
    }
    // Beginners lean on open strings where they fit.
    const open = chordPart(POP, 'violin', 'beginner', opts).notes.filter((n) => n.track === 0 && n.fret === 0).length;
    expect(open).toBeGreaterThanOrEqual(2);
  });

  it('fingers: violin 1 a tone up, cello 4 a fourth up', () => {
    expect([0, 2, 4, 5, 6, 7].map((f) => fingerFor('violin', f))).toEqual([0, 1, 2, 3, 3, 4]);
    expect([0, 2, 3, 4, 5].map((f) => fingerFor('cello', f))).toEqual([0, 1, 2, 3, 4]);
  });

  it('melody: moved into range, strings and fingers placed, left hand from chords on piano', () => {
    const ode = 'E4 E4 F4 G4 G4 F4 E4 D4'.split(' ').map((p) => ({ midi: { E4: 64, F4: 65, G4: 67, D4: 62 }[p]!, beats: 1 }));
    const v = melodyPart(ode, undefined, 'violin', 'beginner', opts);
    if ('error' in v) throw new Error(v.error);
    expect(v.notes.every((n) => n.string !== undefined && n.fret! <= 7)).toBe(true);
    const c = melodyPart(ode, [{ chord: 'C' }, { chord: 'G' }], 'cello', 'beginner', opts);
    if ('error' in c) throw new Error(c.error);
    expect(Math.max(...c.notes.filter((n) => n.track === 0).map((n) => n.midi))).toBeLessThanOrEqual(partRange('cello')[1]);
    expect(c.tracks.length).toBe(2);
    const p = melodyPart(ode, [{ chord: 'C' }, { chord: 'G' }], 'piano', 'intermediate', opts);
    if ('error' in p) throw new Error(p.error);
    expect(p.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
    expect(p.notes.filter((n) => n.track === 0).every((n) => n.midi >= 60)).toBe(true);
    const u = melodyPart(ode, undefined, 'ukulele', 'beginner', opts);
    expect('error' in u).toBe(false);
  });
});
