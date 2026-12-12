import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { arrangeFor, placeLine, skyline } from '@/lib/playground/arrange';
import { readMidi } from '@/lib/playground/midi';
import { getTuning } from '@/lib/theory/instruments';
import { partRange } from '@/lib/music/parts';
import type { Score } from '@/lib/playground/score';

const elise = (() => {
  const r = readMidi(new Uint8Array(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid')), 'Für Elise');
  if ('error' in r) throw new Error(r.error);
  return r.score;
})();

describe('arranging a piece for the learner', () => {
  it('piano keeps both hands', () => {
    const a = arrangeFor(elise, 'piano');
    expect(a.score.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
    expect(a.score.notes.length).toBe(elise.notes.length);
  });

  for (const id of ['violin', 'viola', 'cello', 'guitar', 'ukulele', 'bass4']) {
    it(`${id}: one note at a time, in range, each on a string, and nothing lost from the music`, () => {
      const a = arrangeFor(elise, id);
      const t = getTuning(id, 'standard');
      const mine = a.score.notes.filter((n) => n.track === 0);
      const [lo, hi] = partRange(id);
      expect(mine.every((n) => n.midi >= lo && n.midi <= hi)).toBe(true);
      expect(mine.filter((n) => n.string !== undefined && t.strings[n.string] + n.fret! === n.midi).length / mine.length).toBeGreaterThan(0.95);
      // Monophonic: no two of the learner's notes overlap.
      const s = [...mine].sort((x, y) => x.start - y.start);
      for (let i = 1; i < s.length; i++) expect(s[i].start).toBeGreaterThanOrEqual(s[i - 1].start + s[i - 1].dur - 1e-6);
      expect(a.score.notes.length).toBe(elise.notes.length);
      expect(a.learner).toEqual([0]);
    });
  }

  it('the tune of Für Elise on violin starts E D# E D# E B D C A', () => {
    const line = arrangeFor(elise, 'violin').score.notes.filter((n) => n.track === 0).sort((a, b) => a.start - b.start).slice(0, 9);
    expect(line.map((n) => n.midi % 12)).toEqual([4, 3, 4, 3, 4, 11, 2, 0, 9]);
  });

  it('a guitar piece on guitar keeps its chords, each note on its own string', () => {
    const score = { title: 'Study', bpm: 80, meter: [3, 4] as [number, number], tracks: [{ id: 0, name: 'Guitar', voice: 'guitar-nylon', instrument: 'guitar', tuning: 'standard' }], notes: [40, 52, 55, 59].map((midi) => ({ midi, start: 0, dur: 3, track: 0 })) };
    const a = arrangeFor(score, 'guitar');
    expect(a.score.notes.length).toBe(4);
    const strings = a.score.notes.map((n) => n.string);
    expect(new Set(strings).size).toBe(4);
  });

  it('skyline keeps the top note at each moment and cuts it where the next begins', () => {
    const n = (midi: number, start: number, dur: number) => ({ midi, start, dur, track: 0 });
    expect(skyline([n(60, 0, 2), n(64, 0, 2), n(67, 1, 1)]).map((x) => [x.midi, x.dur])).toEqual([[64, 1], [67, 1]]);
    expect(skyline([n(60, 0, 1), n(48, 0, 1)], true).map((x) => x.midi)).toEqual([48]);
  });

  it('keeps a part written for the instrument where it was placed, in its own tuning', () => {
    const part: Score = {
      title: 'Drop D riff',
      bpm: 90,
      meter: [4, 4],
      tracks: [{ id: 0, name: 'Guitar', voice: 'guitar-acoustic', instrument: 'guitar', tuning: 'dropD' }],
      notes: [
        { midi: 38, start: 0, dur: 1, track: 0, string: 0, fret: 0 },
        { midi: 45, start: 1, dur: 1, track: 0, string: 1, fret: 0 },
      ],
    };
    const { score } = arrangeFor(part, 'guitar');
    expect(score.tracks[0].tuning).toBe('dropD');
    expect(score.notes.map((n) => [n.string, n.fret])).toEqual([[0, 0], [1, 0]]);
  });

  it('places a fretted line where the hand is, not always at the lowest fret', () => {
    const guitar = getTuning('guitar', 'standard').strings;
    // C4 to G4: open position (C on the B string at 1, E open, G on the E string at 3).
    const low = placeLine([60, 62, 64, 65, 67], guitar, 12);
    expect(low.every((p) => p && p.fret <= 4)).toBe(true);
    // The octave up to C5 (only the E string's 8th fret reaches it): the top notes share one
    // position, a span of four frets, rather than climbing the E string fret by fret.
    const scale = placeLine([60, 62, 64, 65, 67, 69, 71, 72], guitar, 12);
    const top = scale.slice(4).map((p) => p!.fret).filter((f) => f > 0);
    expect(Math.max(...top) - Math.min(...top)).toBeLessThanOrEqual(3);
    scale.forEach((p, i) => expect(guitar[p!.string] + p!.fret).toBe([60, 62, 64, 65, 67, 69, 71, 72][i]));
    // D5 then F4 then D5: one hand position (D5 on the E string at 10, F4 on the G string at 10),
    // not a leap from fret 10 down to fret 1 and back.
    const leap = placeLine([74, 65, 74], guitar, 12);
    const frets = leap.map((p) => p!.fret);
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(4);
    leap.forEach((p, i) => expect(guitar[p!.string] + p!.fret).toBe([74, 65, 74][i]));
    // A note out of reach stays unplaced; the rest are still placed.
    expect(placeLine([30, 64], guitar, 12)).toEqual([null, { string: 5, fret: 0 }]);
  });

  it('keeps the guitar part of Für Elise in a few hand positions', () => {
    const r = readMidi(new Uint8Array(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid')), 'Für Elise');
    if ('error' in r) throw new Error(r.error);
    const { score } = arrangeFor(r.score, 'guitar');
    const fretted = score.notes.filter((n) => n.track === 0 && n.fret !== undefined && n.fret > 0);
    let jumps = 0;
    for (let i = 1; i < fretted.length; i++) if (Math.abs(fretted[i].fret! - fretted[i - 1].fret!) > 4) jumps++;
    // Big hand jumps are rare: under 5% of moves.
    expect(jumps / fretted.length).toBeLessThan(0.05);
  });

  it('puts a melody in the octave the instrument plays it in', () => {
    const r = readMidi(new Uint8Array(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid')), 'Für Elise');
    if ('error' in r) throw new Error(r.error);
    const opening = (id: string) => arrangeFor(r.score, id).score.notes.filter((n) => n.track === 0).slice(0, 9);
    // Guitar: an octave below the piano's right hand, E4 to A3, in open position.
    const g = opening('guitar');
    expect(g.map((n) => n.midi)).toEqual([64, 63, 64, 63, 64, 59, 62, 60, 57]);
    expect(g.every((n) => n.fret !== undefined && n.fret <= 4)).toBe(true);
    // Violin: as written, E5 on the open E string.
    expect(opening('violin')[0]).toMatchObject({ midi: 76, fret: 0 });
  });
});

describe('the tune of a piece with inner voices', () => {
  const n = (midi: number, start: number, dur: number) => ({ midi, start, dur, track: 0 }) as never;
  it('drops an inner-voice note that starts while a higher note is held, and keeps the held note whole', () => {
    // Soprano C5 for a beat, with the alto's A4 starting halfway: the tune is C5 then B4, not C5 A4 B4.
    const line = skyline([n(72, 5, 1), n(69, 5.5, 0.5), n(71, 6, 1)]);
    expect(line.map((x: { midi: number; dur: number }) => [x.midi, x.dur])).toEqual([[72, 1], [71, 1]]);
  });
  it('still follows a melody that moves under nothing held, and a bass line under a held low note', () => {
    expect(skyline([n(72, 0, 1), n(69, 1, 1), n(67, 2, 1)]).map((x: { midi: number }) => x.midi)).toEqual([72, 69, 67]);
    expect(skyline([n(40, 0, 2), n(47, 1, 1), n(43, 2, 1)], true).map((x: { midi: number }) => x.midi)).toEqual([40, 43]);
  });
});
