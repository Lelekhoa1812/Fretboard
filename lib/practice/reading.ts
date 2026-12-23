/** Reading notes from a staff: which notes each instrument meets, in the clef its music is written in. */

import { LETTERS, LETTER_PC, type Letter } from '../theory/notes';

export type ReadLevel = 'easy' | 'ledger' | 'sharps';
export type Clef = 'treble' | 'alto' | 'bass';

export interface ReadNote {
  /** The written pitch as a MIDI number; guitar and bass sound an octave below it. */
  midi: number;
  letter: Letter;
  acc: -1 | 0 | 1;
  clef: Clef;
  /** Steps above the bottom line of the staff: 0 on it, 1 in the space above, 8 on the top line. */
  step: number;
}

/** Written ranges: the notes on or near the staff first, then the whole first position with ledger lines. */
const RANGES: Record<string, { clef: Clef | 'both'; easy: [number, number]; wide: [number, number] }> = {
  guitar: { clef: 'treble', easy: [64, 79], wide: [52, 81] },
  bass4: { clef: 'bass', easy: [43, 57], wide: [40, 60] },
  bass5: { clef: 'bass', easy: [43, 57], wide: [35, 60] },
  ukulele: { clef: 'treble', easy: [60, 72], wide: [60, 81] },
  violin: { clef: 'treble', easy: [62, 79], wide: [55, 83] },
  viola: { clef: 'alto', easy: [55, 69], wide: [48, 76] },
  cello: { clef: 'bass', easy: [43, 57], wide: [36, 64] },
  piano: { clef: 'both', easy: [43, 79], wide: [36, 84] },
};

/** How far the written note is above the one that sounds. */
export const writtenShift = (instrument: string) => (instrument === 'guitar' || instrument.startsWith('bass') ? 12 : 0);

/** The diatonic step of each clef's bottom line: E4, F3 and G2. */
const BOTTOM: Record<Clef, number> = { treble: 30, alto: 24, bass: 18 };

export function readingPool(instrument: string, level: ReadLevel): ReadNote[] {
  const r = RANGES[instrument] ?? RANGES.piano;
  const [lo, hi] = level === 'easy' ? r.easy : r.wide;
  const out: ReadNote[] = [];
  for (let midi = lo; midi <= hi; midi++) {
    for (const acc of level === 'sharps' ? ([-1, 0, 1] as const) : ([0] as const)) {
      const natural = midi - acc;
      const letter = LETTERS.find((l) => LETTER_PC[l] === ((natural % 12) + 12) % 12);
      // B♯, C♭, E♯ and F♭ are left out: real, but not where reading starts.
      if (!letter || (acc === 1 && 'BE'.includes(letter)) || (acc === -1 && 'CF'.includes(letter))) continue;
      const clef: Clef = r.clef === 'both' ? (midi >= 60 ? 'treble' : 'bass') : r.clef;
      const octave = Math.floor(natural / 12) - 1;
      out.push({ midi, letter, acc, clef, step: octave * 7 + LETTERS.indexOf(letter) - BOTTOM[clef] });
    }
  }
  return out;
}

export const sameNote = (a: ReadNote, b: ReadNote) => a.midi === b.midi && a.acc === b.acc;

/** Another note from the pool, never the one just shown; one that was missed comes round more often. */
export function nextNote(pool: ReadNote[], previous: ReadNote | null, missed: ReadNote[], random: () => number = Math.random): ReadNote {
  const fresh = (list: ReadNote[]) => list.filter((n) => !previous || !sameNote(n, previous));
  const again = fresh(missed);
  const from = again.length && random() < 0.35 ? again : fresh(pool);
  return from[Math.floor(random() * from.length)];
}
