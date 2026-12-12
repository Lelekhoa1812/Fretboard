import { describe, expect, it } from 'vitest';
import { bestOctave, bestTop, defaultMode, keysNote, padChord, stringsPlace } from '@/lib/playground/typing';

describe('computer keyboard play', () => {
  it('musical typing: A is C of the octave, W is C#, K is the next C', () => {
    expect(keysNote('KeyA', 4)).toBe(60);
    expect(keysNote('KeyW', 4)).toBe(61);
    expect(keysNote('KeyK', 4)).toBe(72);
    expect(keysNote('KeyA', 3)).toBe(48);
    expect(keysNote('KeyQ', 4)).toBeNull();
  });
  it('strings: number row is the top string, lower rows the next strings down', () => {
    // A 4-string instrument (violin G D A E): top = 3.
    expect(stringsPlace('Digit1', 4, 3)).toEqual({ string: 3, fret: 0 });
    expect(stringsPlace('KeyE', 4, 3)).toEqual({ string: 2, fret: 2 });
    expect(stringsPlace('KeyZ', 4, 3)).toEqual({ string: 0, fret: 0 });
    // Guitar shown from the top: Z row is the 3rd string (index 2); shift down to reach the low strings.
    expect(stringsPlace('KeyZ', 6, 5)).toEqual({ string: 2, fret: 0 });
    expect(stringsPlace('KeyZ', 6, 3)).toEqual({ string: 0, fret: 0 });
    expect(stringsPlace('KeyZ', 4, 2)).toBeNull();
  });
  it('chord pads in C: I ii iii IV V vi vii°, seventh with Shift', () => {
    const syms = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'].map((c) => padChord(c, 0)!.symbol);
    expect(syms).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'B°']);
    expect(padChord('Digit5', 0, true)!.symbol).toBe('G7');
    expect(padChord('Digit1', 0, true)!.symbol).toBe('Cmaj7');
    expect(padChord('Digit2', 0, true)!.symbol).toBe('Dm7');
    expect(padChord('Digit7', 0, true)!.symbol).toBe('Bm7♭5');
    expect(padChord('Digit1', 7)!.symbol).toBe('G');
    expect(padChord('Digit6', 10)!.symbol).toBe('Gm');
  });
  it('default mode suits the instrument', () => {
    expect(defaultMode('keyboard', 'piano')).toBe('keys');
    expect(defaultMode('fretted', 'guitar')).toBe('chords');
    expect(defaultMode('fretted', 'bass4')).toBe('strings');
    expect(defaultMode('bowed', 'cello')).toBe('strings');
  });
});

import { PIECES, pieceFor } from '@/lib/playground/pieces';
import { getTuning } from '@/lib/theory/instruments';

describe('starter pieces on every instrument', () => {
  const ode = PIECES.find((p) => p.id === 'ode-to-joy')!.score;
  it('piano keeps both hands', () => {
    expect(pieceFor(ode, 'piano').tracks.map((t) => t.name)).toEqual(ode.tracks.map((t) => t.name));
  });
  for (const id of ['violin', 'viola', 'cello', 'bass4', 'ukulele', 'guitar']) {
    it(`${id}: the line gets a string and fret for every note, the piano plays underneath`, () => {
      const s = pieceFor(ode, id);
      const t = getTuning(id, 'standard');
      const line = s.notes.filter((n) => n.track === 0);
      expect(line.length).toBeGreaterThan(0);
      for (const n of line) {
        expect(n.string, `${id} ${n.midi}`).toBeDefined();
        expect(t.strings[n.string!] + n.fret!).toBe(n.midi);
      }
      expect(s.tracks[1].instrument).toBe('piano');
    });
  }
});

describe('typing reaches the piece', () => {
  it('picks the octave whose keys cover the most notes', () => {
    // Für Elise, right hand: E5 D#5 E5 D#5 E5 B4 D5 C5 A4 — all reach from octave 4 (C4..F5).
    expect(bestOctave([76, 75, 76, 75, 76, 71, 74, 72, 69])).toBe(4);
    // A bass line from C2: the keys start at C2 (octave 2 reaches C2..F3).
    expect(bestOctave([36, 38, 40, 43, 41])).toBe(2);
    // Nothing to fit: the middle.
    expect(bestOctave([])).toBe(4);
  });

  it('picks the four strings that carry the most notes', () => {
    // Guitar notes on the three lowest strings: the rows must reach down to string 0.
    expect(bestTop([{ string: 0, fret: 3 }, { string: 1, fret: 2 }, { string: 2, fret: 0 }], 6)).toBe(3);
    // Notes on the top strings keep the default.
    expect(bestTop([{ string: 5, fret: 0 }, { string: 4, fret: 1 }], 6)).toBe(5);
    // A four-string instrument has one choice.
    expect(bestTop([{ string: 0, fret: 0 }], 4)).toBe(3);
  });
});
