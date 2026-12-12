/**
 * Playing an instrument from the computer keyboard, the way music software does it. Keys are
 * read by physical position (KeyboardEvent.code), so the shape is the same on QWERTY, AZERTY and
 * QWERTZ keyboards.
 *
 * - keys: "musical typing" as in GarageBand and Ableton Live. The middle letter row is the white
 *   keys from C (A S D F G H J K L ; '), the row above the black keys (W E, T Y U, O P);
 *   Z and X move an octave, C and V change how hard notes are played.
 * - strings: each keyboard row is a string, highest string on the number row, and the keys along
 *   a row are frets 0, 1, 2 … (for bowed strings, semitones above the open string). With more
 *   strings than rows, the arrow keys move the rows up and down the strings.
 * - chords: the number keys 1 to 7 play the chords of a key (I ii iii IV V vi vii°), as chord
 *   pads; hold Shift for the seventh chord.
 */

export type TypingMode = 'keys' | 'strings' | 'chords';

/** Musical typing: key code → semitones above the C of the current octave. */
export const KEYS_LAYOUT: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11,
  KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};

/** Rows of the keyboard, top (number row) to bottom, as fret columns. */
export const STRING_ROWS: string[][] = [
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
];

/** The printed character for a key code on a US layout, for labels on screen. */
export function keyCap(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return ({ Semicolon: ';', Quote: "'", Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.', Slash: '/' } as Record<string, string>)[code] ?? code;
}

export const CHORD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'];

/** Musical typing: the note a key plays, or null. octave 4 puts A on middle C (60). */
export function keysNote(code: string, octave: number): number | null {
  const k = KEYS_LAYOUT[code];
  return k === undefined ? null : (octave + 1) * 12 + k;
}

/**
 * Strings: which string and fret a key plays. `top` is the string (0 = lowest) on the number row;
 * the rows below take the next strings down.
 */
export function stringsPlace(code: string, stringCount: number, top: number): { string: number; fret: number } | null {
  for (let r = 0; r < STRING_ROWS.length; r++) {
    const f = STRING_ROWS[r].indexOf(code);
    if (f < 0) continue;
    const s = top - r;
    return s >= 0 && s < stringCount ? { string: s, fret: f } : null;
  }
  return null;
}

/** The highest string shown on the number row, by default the instrument's top string. */
export const defaultTop = (stringCount: number) => stringCount - 1;

/** The typing octave whose 18 keys reach the most of these notes (a tie goes nearest octave 4). */
export function bestOctave(midis: number[]): number {
  let best = 4;
  let most = -1;
  for (const o of [4, 3, 5, 2, 6, 1, 7]) {
    const lo = (o + 1) * 12;
    const n = midis.filter((m) => m >= lo && m <= lo + 17).length;
    if (n > most) {
      best = o;
      most = n;
    }
  }
  return best;
}

/** The number-row string that puts the most of these notes under the four rows of keys. */
export function bestTop(places: Array<{ string: number; fret: number }>, stringCount: number): number {
  let best = defaultTop(stringCount);
  let most = -1;
  for (let t = stringCount - 1; t >= Math.min(3, stringCount - 1); t--) {
    const n = places.filter((p) => {
      const r = t - p.string;
      return r >= 0 && r < STRING_ROWS.length && p.fret < STRING_ROWS[r].length;
    }).length;
    if (n > most) {
      best = t;
      most = n;
    }
  }
  return best;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/**
 * Chord pads: the chord a number key plays in a major key (tonic pitch class), as a symbol and
 * pitch classes from the root. Shift gives the diatonic seventh.
 */
export function padChord(code: string, tonic: number, seventh = false): { degree: number; root: number; tones: number[]; symbol: string; numeral: string } | null {
  const d = CHORD_KEYS.indexOf(code);
  if (d < 0) return null;
  const pcs = (i: number) => (tonic + MAJOR[i % 7] + (i >= 7 ? 12 : 0)) % 12;
  const root = pcs(d);
  const third = (pcs(d + 2) - root + 12) % 12;
  const fifth = (pcs(d + 4) - root + 12) % 12;
  const sev = (pcs(d + 6) - root + 12) % 12;
  const tones = seventh ? [0, third, fifth, sev] : [0, third, fifth];
  const names = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const quality = third === 3 ? (fifth === 6 ? 'dim' : 'm') : '';
  const seventhName = !seventh ? '' : quality === 'dim' ? (sev === 10 ? 'm7♭5' : '°7') : quality === 'm' ? '7' : sev === 11 ? 'maj7' : '7';
  const symbol = quality === 'dim' && seventh ? `${names[root]}${seventhName}` : `${names[root]}${quality === 'dim' ? '°' : quality}${seventhName}`;
  const numerals = ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
  return { degree: d, root, tones, symbol, numeral: numerals[d] };
}

/** The mode a learner most likely wants on an instrument. */
export function defaultMode(family: 'fretted' | 'bowed' | 'keyboard' | undefined, instrument: string): TypingMode {
  if (family === 'keyboard' || !family) return 'keys';
  if (instrument === 'guitar' || instrument === 'ukulele') return 'chords';
  return 'strings';
}
