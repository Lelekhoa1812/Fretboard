import { mod12 } from './notes';

/** Black keys by pitch class. */
const BLACK = new Set([1, 3, 6, 8, 10]);
export const isBlack = (midi: number) => BLACK.has(mod12(midi));

/**
 * A chord's tones stacked closely on the piano, starting from the given inversion, placed around
 * middle C (the lowest note between A#3 and A4, or for low roots an octave up from F3).
 */
export function pianoChord(tonePcs: number[], rootPc: number, inversion = 0): number[] {
  const tones = [...new Set(tonePcs)];
  const base = 48 + rootPc + (rootPc < 5 ? 12 : 0);
  const out: number[] = [];
  for (let k = 0; k < tones.length; k++) {
    let m = base - rootPc + tones[(inversion + k) % tones.length];
    if (k === 0) while (m < base - 2) m += 12;
    else while (m <= out[k - 1]) m += 12;
    out.push(m);
  }
  return out;
}

/** Scientific pitch name of a key: 60 is C4, middle C. */
export function keyName(midi: number, names: (pc: number) => string): string {
  return `${names(mod12(midi))}${Math.floor(midi / 12) - 1}`;
}

/** Keys laid out left to right: white keys in order, black keys between their neighbours. */
export function keyboardLayout(lo: number, hi: number): Array<{ midi: number; black: boolean; x: number }> {
  const out: Array<{ midi: number; black: boolean; x: number }> = [];
  let white = 0;
  for (let m = lo; m <= hi; m++) {
    if (isBlack(m)) out.push({ midi: m, black: true, x: white - 0.3 });
    else out.push({ midi: m, black: false, x: white++ });
  }
  return out;
}

export const whiteCount = (lo: number, hi: number) => keyboardLayout(lo, hi).filter((k) => !k.black).length;
