import { describe, expect, it } from 'vitest';
import { loopOf, readChordSheet } from '@/lib/songs/sheet';
import { arrange, bestCapo, shapeUnderCapo } from '@/lib/songs/arrange';

// A made-up sheet in the usual web layout: chord lines over lyric lines.
const SHEET = `Practice Tune chords
Key: Bb   Capo: none   Tempo: 92 bpm
Tuning: Standard

[Intro]
Bb  F  Gm  Eb

[Verse 1]
Bb              F
A little line of words goes here
Gm                 Eb
And another one about the weather
Bb  F  Gm  Eb

[Chorus]
Eb    F     Bb   Gm
Sing it loud and sing it long
Eb    F     Bb
All night long (x2)

[Bridge]
Cm7  F7sus4  Bbmaj9
`;

describe('reading a chord sheet', () => {
  const s = readChordSheet(SHEET);
  it('keeps sections and chords and drops every lyric line', () => {
    expect(s.sections.map((x) => x.name)).toEqual(['Intro', 'Verse 1', 'Chorus', 'Bridge']);
    expect(s.sections[1].chords).toEqual(['Bb', 'F', 'Gm', 'Eb', 'Bb', 'F', 'Gm', 'Eb']);
    expect(s.sections[2].chords).toEqual(['Eb', 'F', 'Bb', 'Gm', 'Eb', 'F', 'Bb']);
    expect(JSON.stringify(s)).not.toMatch(/weather|Sing it|little line/);
  });
  it('reads key, capo, tempo and tuning', () => {
    expect(s).toMatchObject({ key: 'Bb', capo: 0, bpm: 92, tuning: 'Standard' });
  });
  it('does not take "A" in a lyric for a chord', () => {
    expect(readChordSheet('A man walked down a road\nA day like any other').sections).toHaveLength(0);
  });
  it('reads ChordPro inline chords without the words', () => {
    const c = readChordSheet('{title: x}\n[G]Here we [C]go again and [D]on');
    expect(c.sections[0].chords).toEqual(['G', 'C', 'D']);
    expect(JSON.stringify(c)).not.toMatch(/again/);
  });
  it('collapses repeats into a loop', () => {
    expect(loopOf(['G', 'C', 'G', 'C', 'G', 'C'])).toEqual({ loop: ['G', 'C'], times: 3 });
    expect(loopOf(['G', 'C', 'D'])).toEqual({ loop: ['G', 'C', 'D'], times: 1 });
  });
});

describe('arranging by level', () => {
  const s = readChordSheet(SHEET);
  it('moves chords under a capo', () => {
    expect(shapeUnderCapo('Bb', 3)).toBe('G');
    expect(shapeUnderCapo('Gm', 3)).toBe('Em');
    expect(shapeUnderCapo('G', -2)).toBe('A');
  });
  it('finds the capo that makes the most open shapes', () => {
    expect(bestCapo(['Bb', 'F', 'Gm', 'Eb'])).toEqual({ capo: 3, open: 4 }); // G D Em C
  });
  it('gives beginners open triads with a capo', () => {
    const a = arrange(s.sections, 'beginner');
    expect(a.capo).toBe(3);
    expect(a.chords).toEqual(['G', 'D', 'Em', 'C', 'Am']);
    expect(a.notes.join(' ')).toMatch(/Capo on fret 3/);
  });
  it('keeps sevenths for intermediates and everything for experts', () => {
    expect(arrange(s.sections, 'intermediate').sections[3].chords.join(' ')).toMatch(/m7 .*7sus4 .*maj7/);
    const e = arrange(s.sections, 'expert');
    expect(e.capo).toBe(0);
    expect(e.sections[3].chords).toEqual(['Cm7', 'F7sus4', 'Bbmaj9']);
  });
});

describe('sung lines', () => {
  it('counts lines of words under chords without keeping them', async () => {
    const { readChordSheet } = await import('@/lib/songs/sheet');
    const song = readChordSheet('[Verse]\nG        D\nsome words that are sung here\nEm       C\nand more words sung after that\n');
    expect(song.lyricLines).toBe(2);
    expect(JSON.stringify(song)).not.toMatch(/words/);
    const piece = readChordSheet('[Intro]\nAm F C G\nAm F C G\n[Theme]\nF G Em Am\nF G C C\n');
    expect(piece.lyricLines).toBe(0);
    expect(piece.chordLines).toBe(4);
  });
});

describe('a header line that names the strings is not a chord line', () => {
  it('leaves "Tuning: G C E A" out of the chords, sections and key', () => {
    const s = readChordSheet('Tuning: G C E A\nCapo: 0\nKey: Am\n\n[Intro]\nAm G C\n\n[Verse 1]\nAm G C F\nWords go here');
    expect(s.tuning).toBe('G C E A');
    expect(s.sections.map((x) => x.name)).toEqual(['Intro', 'Verse 1']);
    expect(s.chords).toEqual(['Am', 'G', 'C', 'F']);
    // A guitar sheet's standard-tuning line is the same trap.
    expect(readChordSheet('Tuning: E A D G B E\n[Chorus]\nG D Em C').chords).toEqual(['G', 'D', 'Em', 'C']);
  });
  it('still reads a chord line that merely starts with a chord named like a header word', () => {
    expect(readChordSheet('[Intro]\nC G Am F').chords).toEqual(['C', 'G', 'Am', 'F']);
  });
});

describe('numeralsOf', () => {
  it('writes each chord as a numeral in the key, lower case for minor, extensions kept', async () => {
    const { numeralsOf } = await import('../lib/songs/harmony');
    expect(numeralsOf(['D', 'G', 'A', 'A7', 'Bm', 'Dsus4'], { tonic: 2, minor: false })).toEqual({ D: 'I', G: 'IV', A: 'V', A7: 'V7', Bm: 'vi', Dsus4: 'Isus4' });
    expect(numeralsOf(['Am', 'G', 'C', 'F', 'E7'], { tonic: 9, minor: true })).toEqual({ Am: 'i', G: 'VII', C: 'III', F: 'VI', E7: 'V7' });
    expect(numeralsOf(['C', 'Bb', 'F'], { tonic: 0, minor: false })).toEqual({ C: 'I', Bb: '♭VII', F: 'IV' });
    expect(numeralsOf(['Bdim', 'G/B'], { tonic: 0, minor: false })).toEqual({ Bdim: 'vii°', 'G/B': 'V' });
  });
});

describe('numerals from the key the chords themselves sit in', () => {
  it('gives the same numerals whatever key or capo a sheet states', async () => {
    const { keyOfChords, numeralsOf } = await import('../lib/songs/harmony');
    const of = (chords: string[]) => {
      const k = keyOfChords(chords)!;
      return numeralsOf(chords, { tonic: k.tonic, minor: k.mode === 'minor' });
    };
    expect(of(['D', 'G', 'A', 'A7'])).toEqual({ D: 'I', G: 'IV', A: 'V', A7: 'V7' });
    expect(of(['Am', 'G', 'C', 'F'])).toMatchObject({ Am: 'i', G: 'VII', C: 'III', F: 'VI' });
    expect(of(['C', 'G', 'Am', 'F'])).toEqual({ C: 'I', G: 'V', Am: 'vi', F: 'IV' });
  });
});
