import { describe, expect, it } from 'vitest';
import { nextNote, readingPool, sameNote } from '@/lib/practice/reading';

const find = (inst: string, midi: number, acc = 0) => readingPool(inst, 'sharps').find((n) => n.midi === midi && n.acc === acc);

describe('reading the staff', () => {
  it('puts notes where each clef has them', () => {
    expect(find('violin', 64)).toMatchObject({ letter: 'E', clef: 'treble', step: 0 });
    expect(find('violin', 77)).toMatchObject({ letter: 'F', step: 8 });
    expect(find('cello', 43)).toMatchObject({ letter: 'G', clef: 'bass', step: 0 });
    expect(find('viola', 60)).toMatchObject({ letter: 'C', clef: 'alto', step: 4 });
    expect(find('piano', 60)).toMatchObject({ clef: 'treble', step: -2 });
    expect(find('piano', 59)).toMatchObject({ clef: 'bass', step: 9 });
  });
  it('spells sharps and flats on their own lines, without B♯ or F♭', () => {
    expect(find('violin', 66, 1)).toMatchObject({ letter: 'F', step: 1 });
    expect(find('violin', 66, -1)).toMatchObject({ letter: 'G', step: 2 });
    expect(readingPool('violin', 'sharps').some((n) => (n.acc === 1 && 'BE'.includes(n.letter)) || (n.acc === -1 && 'CF'.includes(n.letter)))).toBe(false);
    expect(readingPool('violin', 'ledger').every((n) => n.acc === 0)).toBe(true);
  });
  it('keeps the easy notes on or next to the staff', () => {
    for (const inst of ['guitar', 'bass4', 'bass5', 'ukulele', 'violin', 'viola', 'cello'])
      for (const n of readingPool(inst, 'easy')) expect(n.step, `${inst} ${n.midi}`).toBeGreaterThanOrEqual(-2), expect(n.step).toBeLessThanOrEqual(10);
  });
  it('never repeats the note just shown, and brings missed ones back', () => {
    const pool = readingPool('guitar', 'easy');
    let i = 0;
    const seq = [0.1, 0.9, 0.5, 0.2, 0.7];
    const random = () => seq[i++ % seq.length];
    let prev = pool[0];
    for (let k = 0; k < 50; k++) {
      const n = nextNote(pool, prev, [pool[3]], random);
      expect(sameNote(n, prev)).toBe(false);
      prev = n;
    }
    expect(nextNote(pool, null, [pool[3]], () => 0)).toBe(pool[3]);
  });
});
