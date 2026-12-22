import { describe, expect, it } from 'vitest';
import { describePlayed } from '@/lib/playground/heard';
import { PIECES, pieceOn } from '@/lib/playground/pieces';

const guitar = { instrument: 'guitar', tuning: 'standard', accidentals: 'flats' as const };

describe('Play names what you played', () => {
  it('names one note with its string and fret', () => {
    // Standard tuning, lowest string first: E2 A2 D3 G3 B3 E4. The A string at fret 2 is B2 (47).
    expect(describePlayed([47], { midi: 47, pos: { string: 1, fret: 2 } }, guitar)).toEqual({ name: 'B', where: 'A string, fret 2' });
  });

  it('tells the two E strings apart', () => {
    expect(describePlayed([40], { midi: 40, pos: { string: 0, fret: 0 } }, guitar).where).toBe('low E string, open');
    expect(describePlayed([64], { midi: 64, pos: { string: 5, fret: 0 } }, guitar).where).toBe('high E string, open');
  });

  it('says position, not fret, on a bowed instrument', () => {
    // Violin G D A E: the A string (69) two semitones up is B (71). A "position" is where the whole hand sits, so it is not said here.
    expect(describePlayed([71], { midi: 71, pos: { string: 2, fret: 2 } }, { instrument: 'violin', tuning: 'standard', accidentals: 'flats' }).where).toBe('A string, 2 semitones up');
  });

  it('gives a piano note its octave', () => {
    expect(describePlayed([60], { midi: 60 }, { instrument: 'piano', tuning: 'standard', accidentals: 'flats' })).toEqual({ name: 'C4', where: 'Octave 4' });
  });

  it('names the chord that notes held together make', () => {
    const c = describePlayed([48, 52, 55], { midi: 55 }, guitar);
    expect(c.name).toBe('C');
    expect(c.where).toMatch(/^C major: C E G$/);
    // An open Am shape, low to high: A E A C E. The notes are listed in chord order.
    expect(describePlayed([45, 52, 57, 60, 64], { midi: 64 }, guitar)).toEqual({ name: 'Am', where: 'A minor: A C E' });
  });

  it('lists notes that make no complete chord, with the nearest one', () => {
    const r = describePlayed([60, 61], { midi: 61 }, guitar);
    expect(r.name).toBe('C D♭');
  });
});

describe('Starter pieces follow the instrument', () => {
  const scale = PIECES.find((p) => p.id === 'c-major-scale')!;

  it('drops "hands together" off a keyboard', () => {
    expect(pieceOn(scale, 'guitar').title).toBe('C major scale, up and down');
    expect(pieceOn(scale, 'guitar').score.title).toBe('C major scale, up and down');
    expect(pieceOn(scale, 'piano').title).toBe('C major scale, hands together');
  });

  it('leaves other pieces as they are', () => {
    const ode = PIECES.find((p) => p.id === 'ode-to-joy')!;
    expect(pieceOn(ode, 'cello')).toEqual({ title: 'Ode to Joy', score: ode.score });
  });
});
