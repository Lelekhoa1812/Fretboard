/**
 * Where notes are written on a staff, for each clef a player of these instruments meets. The positions are
 * plain arithmetic on letter names, so the coach reads them from here and never from memory.
 *
 * A staff position counts steps up from the bottom line: 0 is the bottom line, 1 the first space, 2 the second
 * line … 8 the top line; 9 is the space above it, 10 the first ledger line above; -1 is the space below the bottom
 * line, -2 the first ledger line below.
 */
export type Clef = 'treble' | 'bass' | 'alto' | 'tenor';

/** The note on each clef's bottom line. */
const BOTTOM_LINE: Record<Clef, { letter: string; octave: number }> = {
  treble: { letter: 'E', octave: 4 },
  bass: { letter: 'G', octave: 2 },
  alto: { letter: 'F', octave: 3 },
  tenor: { letter: 'D', octave: 3 },
};

const LETTERS = 'CDEFGAB';
/** Diatonic steps above C0: C4 is 28, so a position is a plain difference. */
const step = (letter: string, octave: number) => octave * 7 + LETTERS.indexOf(letter);
const nameAt = (n: number) => `${LETTERS[((n % 7) + 7) % 7]}${Math.floor(n / 7)}`;
const ordinal = (n: number) => ['first', 'second', 'third', 'fourth', 'fifth'][n - 1];

/** The names of the five lines and four spaces, bottom to top. */
export function clefLines(clef: Clef): { lines: string[]; spaces: string[] } {
  const b = BOTTOM_LINE[clef];
  const base = step(b.letter, b.octave);
  return {
    lines: [0, 2, 4, 6, 8].map((p) => nameAt(base + p)),
    spaces: [1, 3, 5, 7].map((p) => nameAt(base + p)),
  };
}

/** A staff position in words. */
export function describePosition(pos: number): string {
  if (pos >= 0 && pos <= 8) {
    if (pos % 2 === 0) return `the ${ordinal(pos / 2 + 1)} line from the bottom${pos === 4 ? ' (the middle line)' : ''}`;
    return `the ${ordinal((pos - 1) / 2 + 1)} space from the bottom`;
  }
  if (pos > 8) {
    if (pos === 9) return 'the space just above the top line';
    return pos % 2 === 0 ? `ledger line ${(pos - 8) / 2} above the staff` : `the space above ledger line ${(pos - 9) / 2}`;
  }
  if (pos === -1) return 'the space just below the bottom line';
  return pos % 2 === 0 ? `ledger line ${-pos / 2} below the staff` : `the space below ledger line ${(-pos - 1) / 2}`;
}

/** Where a natural note (letter and octave) sits on a clef. */
export function staffPosition(clef: Clef, letter: string, octave: number): number {
  const b = BOTTOM_LINE[clef];
  return step(letter.toUpperCase(), octave) - step(b.letter, b.octave);
}

/** Reads "C4", "A♯3", "Bb2": the letter, the accidental if any, and the octave (C4 is middle C). */
export function parsePitch(text: string): { letter: string; accidental: '' | '♯' | '♭'; octave: number } | null {
  const m = /^\s*([A-Ga-g])\s*([#♯b♭]?)\s*(-?\d)\s*$/.exec(text);
  if (!m) return null;
  return { letter: m[1].toUpperCase(), accidental: m[2] === '#' || m[2] === '♯' ? '♯' : m[2] === 'b' || m[2] === '♭' ? '♭' : '', octave: Number(m[3]) };
}

/** Each instrument's clefs, with what a player is told about how the music is written. */
export const READS: Record<string, { main: Clef; text: string }> = {
  guitar: { main: 'treble', text: 'treble clef; guitar music is written an octave higher than it sounds' },
  bass4: { main: 'bass', text: 'bass clef; bass guitar music is written an octave higher than it sounds' },
  bass5: { main: 'bass', text: 'bass clef; bass guitar music is written an octave higher than it sounds' },
  ukulele: { main: 'treble', text: 'treble clef' },
  violin: { main: 'treble', text: 'treble clef' },
  viola: { main: 'alto', text: 'alto clef, and treble clef for high passages' },
  cello: { main: 'bass', text: 'bass clef, tenor clef for higher passages, and treble clef for the highest; in modern editions treble clef is at the pitch it sounds, but some older editions write it an octave higher than it sounds, so check the edition' },
  piano: { main: 'treble', text: 'treble clef (usually the right hand) and bass clef (usually the left hand)' },
};

/** The staff facts for one clef, and for one note on it when given. */
export function staffFacts(clef: Clef, pitch?: { letter: string; accidental: '' | '♯' | '♭'; octave: number }) {
  const { lines, spaces } = clefLines(clef);
  const middleC = describePosition(staffPosition(clef, 'C', 4));
  const out: { clef: Clef; lines: string[]; spaces: string[]; middleC: string; written?: string } = {
    clef,
    lines,
    spaces,
    middleC: `middle C (C4) is written on ${middleC}`,
  };
  if (pitch) {
    const where = describePosition(staffPosition(clef, pitch.letter, pitch.octave));
    out.written = `${pitch.letter}${pitch.accidental}${pitch.octave} is written on ${where}${pitch.accidental ? `, at the same height as ${pitch.letter}${pitch.octave}, with a ${pitch.accidental === '♯' ? 'sharp' : 'flat'} sign before it` : ''}`;
  }
  return out;
}
