/**
 * Pitch spelling. A note is a letter plus an accidental, so F# major spells
 * its seventh as E#, not F. Pitch class arithmetic alone cannot do that.
 */

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Letter = (typeof LETTERS)[number];
export const LETTER_PC: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export interface Note {
  letter: Letter;
  /** -2 double flat … +2 double sharp */
  acc: number;
}

export type AccidentalPreference = 'flats' | 'sharps';

export const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function pc(note: Note): number {
  return mod12(LETTER_PC[note.letter] + note.acc);
}

const ASCII_ACC: Record<string, string> = { '-2': 'bb', '-1': 'b', '0': '', '1': '#', '2': '##' };
const DISPLAY_ACC: Record<string, string> = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };

/** ASCII spelling, stable for ids and model I/O: "F#", "Bb", "Cbb". */
export function noteId(note: Note): string {
  return note.letter + ASCII_ACC[String(note.acc)];
}

/** Typeset spelling for display: "F♯", "B♭". */
export function noteLabel(note: Note): string {
  return note.letter + DISPLAY_ACC[String(note.acc)];
}

/** Parses "F#", "f♯", "Bb", "B♭", "Ebb", "C##", "E#". Returns null when it is not a note. */
export function parseNote(input: string): Note | null {
  const s = input.trim().replace(/♯/g, '#').replace(/♭/g, 'b').replace(/𝄪/g, '##').replace(/𝄫/g, 'bb');
  if (!s) return null;
  const letter = s[0].toUpperCase() as Letter;
  if (!LETTERS.includes(letter)) return null;
  const rest = s.slice(1);
  if (rest === '') return { letter, acc: 0 };
  if (/^#{1,2}$/.test(rest)) return { letter, acc: rest.length };
  if (/^b{1,2}$/.test(rest)) return { letter, acc: -rest.length };
  return null;
}

/** The twelve roots offered in pickers, spelled by preference. */
export function rootChoices(pref: AccidentalPreference): Note[] {
  return Array.from({ length: 12 }, (_, i) => noteFromPc(i, pref));
}

/** Simplest spelling of a pitch class under a preference. */
export function noteFromPc(pitchClass: number, pref: AccidentalPreference): Note {
  const p = mod12(pitchClass);
  for (const letter of LETTERS) if (LETTER_PC[letter] === p) return { letter, acc: 0 };
  if (pref === 'sharps') {
    const letter = LETTERS.find((l) => LETTER_PC[l] === mod12(p - 1))!;
    return { letter, acc: 1 };
  }
  const letter = LETTERS.find((l) => LETTER_PC[l] === mod12(p + 1))!;
  return { letter, acc: -1 };
}

/** Re-spell a note with the fewest accidentals under a preference (E# -> F, Cb -> B). */
export function simplify(note: Note, pref: AccidentalPreference): Note {
  const awkward = Math.abs(note.acc) >= 2 || (note.acc !== 0 && isNaturalPc(pc(note)));
  return awkward ? noteFromPc(pc(note), pref) : note;
}

function isNaturalPc(p: number): boolean {
  return LETTERS.some((l) => LETTER_PC[l] === p);
}

/**
 * Interval tokens: "1", "b3", "#5", "bb7", "9", "#11", "b13".
 * Degree decides the letter, semitones decide the accidental.
 */
const MAJOR_DEGREE_SEMIS = [0, 2, 4, 5, 7, 9, 11];

export interface Interval {
  token: string;
  degree: number; // 1-based, may exceed 7 (9, 11, 13)
  semitones: number; // from root, may exceed 12
}

export function parseInterval(token: string): Interval {
  const m = /^(bb|b|##|#)?(\d{1,2})$/.exec(token);
  if (!m) throw new Error(`Bad interval token: ${token}`);
  const shift = m[1] === 'bb' ? -2 : m[1] === 'b' ? -1 : m[1] === '##' ? 2 : m[1] === '#' ? 1 : 0;
  const degree = Number(m[2]);
  const simple = ((degree - 1) % 7) + 1;
  const octaves = Math.floor((degree - 1) / 7);
  let semitones = MAJOR_DEGREE_SEMIS[simple - 1] + 12 * octaves + shift;
  // In most usage a "dim 7" (bb7) etc. stays as written; unison-family degrees keep shift.
  if (semitones < 0) semitones += 12;
  return { token, degree, semitones };
}

/** Spell the note an interval above a root: spell(F#, "7") -> E#. */
export function spell(root: Note, interval: Interval): Note {
  const rootIndex = LETTERS.indexOf(root.letter);
  const letter = LETTERS[(rootIndex + interval.degree - 1) % 7];
  const target = mod12(pc(root) + interval.semitones);
  let acc = target - LETTER_PC[letter];
  if (acc > 6) acc -= 12;
  if (acc < -6) acc += 12;
  return { letter, acc };
}

/** Pick the better spelled root for a key or chord on a pitch class (fewest accidentals in the result). */
export function bestRootSpelling(pitchClass: number, intervals: Interval[], pref: AccidentalPreference): Note {
  const candidates: Note[] = [];
  for (const letter of LETTERS) {
    for (const acc of [-1, 0, 1]) {
      const n = { letter, acc };
      if (pc(n) === mod12(pitchClass)) candidates.push(n);
    }
  }
  const cost = (root: Note) =>
    intervals.reduce((sum, iv) => {
      const a = spell(root, iv).acc;
      return sum + (Math.abs(a) >= 2 ? 10 : Math.abs(a));
    }, 0) + Math.abs(root.acc) * 0.5;
  candidates.sort((a, b) => {
    const d = cost(a) - cost(b);
    if (d !== 0) return d;
    // tie: honour the user's preference
    const pa = pref === 'sharps' ? -a.acc : a.acc;
    const pb = pref === 'sharps' ? -b.acc : b.acc;
    return pa - pb;
  });
  return candidates[0];
}

export const PITCH_NAMES_FOR_DISPLAY = (pref: AccidentalPreference) => rootChoices(pref).map(noteLabel);

/** MIDI note number to frequency (A4 = 440 by default). */
export const midiToHz = (midi: number, a4 = 440) => a4 * Math.pow(2, (midi - 69) / 12);
export const hzToMidi = (hz: number, a4 = 440) => 69 + 12 * Math.log2(hz / a4);

const DEGREE_NAMES = ['unison', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'];

/**
 * The spelled interval from one note up to another, named by letter distance
 * (C→E♭ is a minor third, C→D♯ an augmented second), within one octave.
 */
export function intervalBetween(from: Note, to: Note): { name: string; short: string; semitones: number } {
  const degree = ((LETTERS.indexOf(to.letter) - LETTERS.indexOf(from.letter) + 7) % 7) + 1;
  const semitones = mod12(pc(to) - pc(from));
  let diff = semitones - MAJOR_DEGREE_SEMIS[degree - 1];
  if (diff > 6) diff -= 12;
  if (diff < -6) diff += 12;
  const perfect = degree === 1 || degree === 4 || degree === 5;
  const quality = perfect
    ? diff === 0 ? 'perfect' : diff < 0 ? (diff === -1 ? 'diminished' : 'doubly diminished') : diff === 1 ? 'augmented' : 'doubly augmented'
    : diff === 0 ? 'major' : diff === -1 ? 'minor' : diff === -2 ? 'diminished' : diff === 1 ? 'augmented' : diff < -2 ? 'doubly diminished' : 'doubly augmented';
  const abbr: Record<string, string> = { perfect: 'P', major: 'M', minor: 'm', diminished: 'd', augmented: 'A', 'doubly diminished': 'dd', 'doubly augmented': 'AA' };
  const name = degree === 1 && quality === 'perfect' ? 'unison' : `${quality} ${DEGREE_NAMES[degree - 1]}`;
  return { name, short: `${abbr[quality]}${degree}`, semitones };
}
