import { describe, expect, it } from 'vitest';
import { parseNote, noteId, spell, parseInterval } from '../lib/theory/notes';
import { CHORD_QUALITIES, buildChord, getQuality, identifyChord, parseChordSymbol } from '../lib/theory/chords';
import { SCALE_BY_ID, SCALE_TYPES, buildScale, diatonicChords, relatedKeys, scaleOnPc } from '../lib/theory/scales';
import { INSTRUMENTS, getTuning } from '../lib/theory/instruments';
import { findVoicings } from '../lib/theory/voicings';

const n = (s: string) => parseNote(s)!;
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).join(' ');

describe('spelling', () => {
  it('spells F# major with E#', () => {
    expect(ids(buildScale(n('F#'), SCALE_BY_ID.get('major')!).degrees)).toBe('F# G# A# B C# D# E#');
  });
  it('spells Gb major with Cb', () => {
    expect(ids(buildScale(n('Gb'), SCALE_BY_ID.get('major')!).degrees)).toBe('Gb Ab Bb Cb Db Eb F');
  });
  it('spells Ab natural minor with Cb and Fb', () => {
    expect(ids(buildScale(n('Ab'), SCALE_BY_ID.get('minor')!).degrees)).toBe('Ab Bb Cb Db Eb Fb Gb');
  });
  it('spells diminished seventh with double flat', () => {
    expect(ids(buildChord(n('C'), getQuality('dim7')!).tones)).toBe('C Eb Gb Bbb');
  });
  it('spells G# harmonic minor with F##', () => {
    expect(ids(buildScale(n('G#'), SCALE_BY_ID.get('harmonicMinor')!).degrees)).toBe('G# A# B C# D# E F##');
  });
  it('spell handles compound intervals', () => {
    expect(noteId(spell(n('D'), parseInterval('b9')))).toBe('Eb');
    expect(noteId(spell(n('A'), parseInterval('#11')))).toBe('D#');
  });
  it('picks Db over C# for the major scale on pc 1', () => {
    expect(noteId(scaleOnPc(1, SCALE_BY_ID.get('major')!, 'sharps').root)).toBe('Db');
  });
  it('every catalogue entry spells without triple accidentals', () => {
    for (const q of CHORD_QUALITIES) for (let r = 0; r < 12; r++) {
      const c = buildChord(scaleOnPc(r, SCALE_BY_ID.get('major')!, 'flats').root, q);
      for (const t of c.tones) expect(Math.abs(t.note.acc)).toBeLessThanOrEqual(2);
    }
    for (const t of SCALE_TYPES) expect(t.formula.length).toBeGreaterThan(4);
  });
});

describe('chord symbols', () => {
  const cases: Record<string, string> = {
    C: 'C E G', Cm7: 'C Eb G Bb', 'F#m7b5': 'F# A C E', Bbmaj7: 'Bb D F A', 'E7#9': 'E G# B D F##',
    'Cmaj7': 'C E G B', 'CM7': 'C E G B', 'C-7': 'C Eb G Bb', 'Dsus4': 'D G A', 'G13': 'G B D F A E',
    'Ebm(maj7)': 'Eb Gb Bb D', 'Ab6/9': 'Ab C Eb F Bb', 'Bø7': 'B D F A', 'Fdim7': 'F Ab Cb Ebb',
  };
  for (const [sym, tones] of Object.entries(cases)) {
    it(sym, () => expect(ids(parseChordSymbol(sym)!.tones)).toBe(tones));
  }
  it('slash chords keep the bass', () => {
    const c = parseChordSymbol('C/E')!;
    expect(c.symbol).toBe('C/E');
    expect(noteId(c.bass!)).toBe('E');
  });
  it('rejects non-chords', () => {
    expect(parseChordSymbol('hello')).toBeNull();
    expect(parseChordSymbol('Cxyz')).toBeNull();
  });
});

describe('keys', () => {
  it('Bb major triads', () => {
    const d = diatonicChords(buildScale(n('Bb'), SCALE_BY_ID.get('major')!), 3);
    expect(d.map((x) => x.roman).join(' ')).toBe('I ii iii IV V vi vii°');
    expect(d.map((x) => x.chord.symbol).join(' ')).toBe('Bb Cm Dm Eb F Gm Adim');
  });
  it('A harmonic minor sevenths', () => {
    const d = diatonicChords(buildScale(n('A'), SCALE_BY_ID.get('harmonicMinor')!), 4);
    expect(d.map((x) => x.chord.symbol).join(' ')).toBe('AmMaj7 Bm7b5 CaugMaj7 Dm7 E7 Fmaj7 G#dim7');
    expect(d.map((x) => x.roman).join(' ')).toBe('i(maj7) iiø7 III+maj7 iv7 V7 VImaj7 vii°7');
  });
});

describe('identify', () => {
  it('names C E G B as Cmaj7', () => {
    expect(identifyChord([0, 4, 7, 11])[0].chord.symbol).toBe('Cmaj7');
  });
  it('names A C E as Am', () => {
    expect(identifyChord([9, 0, 4])[0].chord.symbol).toBe('Am');
  });
  it('uses bass for inversions', () => {
    expect(identifyChord([0, 4, 7], { bassPc: 4 })[0].chord.symbol).toBe('C/E');
  });
});

describe('voicings', () => {
  const std = getTuning('guitar', 'standard');
  it('finds the open C shape', () => {
    const v = findVoicings(parseChordSymbol('C')!, std, { limit: 12 });
    expect(v.map((x) => x.id)).toContain('x-3-2-0-1-0');
  });
  it('finds the open G and E-shape barre for F', () => {
    expect(findVoicings(parseChordSymbol('G')!, std, { limit: 12 }).map((x) => x.id)).toContain('3-2-0-0-0-3');
    expect(findVoicings(parseChordSymbol('F')!, std, { limit: 12 }).map((x) => x.id)).toContain('1-3-3-2-1-1');
  });
  it('finds open Am7 and Dm', () => {
    expect(findVoicings(parseChordSymbol('Am7')!, std, { limit: 12 }).map((x) => x.id)).toContain('x-0-2-0-1-0');
    expect(findVoicings(parseChordSymbol('Dm')!, std, { limit: 12 }).map((x) => x.id)).toContain('x-x-0-2-3-1');
  });
  it('every quality has at least one guitar voicing for every root', () => {
    for (const q of CHORD_QUALITIES) for (let r = 0; r < 12; r++) {
      const chord = buildChord(scaleOnPc(r, SCALE_BY_ID.get('major')!, 'flats').root, q);
      expect(findVoicings(chord, std, { maxFret: 15 }).length, chord.symbol).toBeGreaterThan(0);
    }
  });
  it('every voicing is physically valid', () => {
    for (const sym of ['C', 'Fmaj7', 'Bm7b5', 'E7#9', 'Abm9', 'G13', 'D6/9']) {
      for (const v of findVoicings(parseChordSymbol(sym)!, std)) {
        const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
        const fingers = new Set(v.fingers.filter((f): f is number => f !== null && f > 0));
        expect(fingers.size).toBeLessThanOrEqual(4);
      }
    }
  });
  it('voices triads on every stringed instrument', () => {
    for (const inst of INSTRUMENTS.filter((i) => i.family !== 'keyboard')) {
      const t = inst.tunings[0];
      expect(findVoicings(parseChordSymbol('G')!, t).length, inst.id).toBeGreaterThan(0);
    }
    expect(findVoicings(parseChordSymbol('C')!, getTuning('ukulele', 'standard')).map((v) => v.id)).toContain('0-0-0-3');
  });
  it('respects a hand-position window', () => {
    for (const v of findVoicings(parseChordSymbol('A')!, std, { window: [5, 8] })) {
      for (const f of v.frets) if (f !== null && f > 0) expect(f).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('related keys', () => {
  const rel = (root: string, id: string) => relatedKeys(buildScale(parseNote(root)!, SCALE_BY_ID.get(id)!)).map((r) => `${r.relation}: ${r.root} ${r.scale}`);
  it('E♭ major → C minor, E♭ minor', () => expect(rel('Eb', 'major')).toEqual(['relative minor: C minor', 'parallel minor: Eb minor']));
  it('F♯ minor → A major', () => expect(rel('F#', 'minor')).toEqual(['relative major: A major', 'parallel major: F# major']));
  it('D Dorian → parent C major, relative minor A', () => expect(rel('D', 'dorian')).toEqual(['parent major: C major', 'relative minor of the parent key: A minor', 'parallel major: D major']));
  it('G♯ Phrygian → parent E major', () => expect(rel('G#', 'phrygian')[0]).toBe('parent major: E major'));
  it('harmonic minor has only a parallel key', () => expect(rel('A', 'harmonicMinor')).toEqual(['parallel major: A major']));
});

describe('commonVoicing: the shapes teachers show first', () => {
  it.each([
    ['C', 'x32010'], ['D', 'xx0232'], ['A', 'x02220'], ['G', '320003'], ['E', '022100'], ['Am', 'x02210'], ['Em', '022000'], ['Dm', 'xx0231'],
    ['E7', '020100'], ['D7', 'xx0212'], ['Fmaj7', 'xx3210'], ['F', '133211'], ['Bm', 'x24432'], ['F#m', '244222'], ['Bb', 'x1333x'], ['C#m', 'x46654'],
  ])('%s is %s', async (sym, shape) => {
    const { commonVoicing } = await import('@/lib/theory/voicings');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const { getTuning } = await import('@/lib/theory/instruments');
    const v = commonVoicing(parseChordSymbol(sym)!, getTuning('guitar', 'standard'))!;
    expect(v.frets.map((f) => (f === null ? 'x' : f)).join('')).toBe(shape);
  });
});

describe('standard shapes carry method-book fingerings', () => {
  it.each([
    ['Am', 'x02310'], ['E', '023100'], ['D', 'xx0132'], ['C', 'x32010'], ['F', '134211'], ['Bm', 'x13421'], ['Bb', 'x1333x'],
  ])('%s is fingered %s', async (sym, want) => {
    const { commonVoicing } = await import('@/lib/theory/voicings');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const { getTuning } = await import('@/lib/theory/instruments');
    const v = commonVoicing(parseChordSymbol(sym)!, getTuning('guitar', 'standard'))!;
    expect(v.fingers.map((f) => (f === null ? 'x' : f)).join('')).toBe(want);
    // every fretted note has a finger, every open string 0
    v.frets.forEach((f, i) => expect(f === null ? v.fingers[i] === null : f === 0 ? v.fingers[i] === 0 : (v.fingers[i] ?? 0) > 0).toBe(true));
  });

  it('every fingering in the table matches its shape', async () => {
    const mod = await import('@/lib/theory/voicings');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const { getTuning } = await import('@/lib/theory/instruments');
    const t = getTuning('guitar', 'standard');
    for (const sym of ['C', 'D', 'E', 'G', 'A', 'Am', 'Em', 'Dm', 'E7', 'A7', 'D7', 'G7', 'C7', 'B7', 'Cmaj7', 'Fmaj7', 'Amaj7', 'Dmaj7', 'Gmaj7', 'Am7', 'Em7', 'Dm7', 'Asus2', 'Asus4', 'Dsus2', 'Dsus4', 'Esus4', 'E5', 'A5', 'D5', 'Cadd9', 'G6', 'D6', 'A6']) {
      const v = mod.standardShape(parseChordSymbol(sym)!, t);
      expect(v, sym).toBeTruthy();
      v!.frets.forEach((f, i) => expect(f === null ? v!.fingers[i] === null : f === 0 ? v!.fingers[i] === 0 : (v!.fingers[i] ?? 0) > 0, `${sym} string ${i}`).toBe(true));
    }
  });
});
