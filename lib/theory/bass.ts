import type { Chord } from './chords';

const OPEN_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export interface Stop {
  /** The open string's name, e.g. "E". */
  string: string;
  fret: number;
  note: string;
}

/**
 * Where a bassist plays a chord's root and its fifth in one hand position: the lowest root within
 * the first frets, then the fifth on the same or a higher string closest to that fret (usually
 * two frets up on the next string). The coach reads these rather than working positions out.
 */
export function rootAndFifth(chord: Chord, strings: number[], maxFret = 7): { root: Stop; fifth: Stop | null } | null {
  const rootPc = chord.tones[0]?.pc;
  if (rootPc === undefined) return null;
  let root: { i: number; fret: number; midi: number } | null = null;
  strings.forEach((open, i) => {
    for (let fret = 0; fret <= maxFret; fret++) {
      const midi = open + fret;
      // The lowest root; at the same pitch an open string (or the lower fret) is easier to find and to read.
      if (midi % 12 === rootPc && (!root || midi < root.midi || (midi === root.midi && fret < root.fret))) root = { i, fret, midi };
    }
  });
  if (!root) return null;
  const r = root as { i: number; fret: number; midi: number };
  const stop = (i: number, fret: number, note: string): Stop => ({ string: OPEN_NAMES[strings[i] % 12], fret, note });
  const fifthTone = chord.tones.find((t) => /^[b#♭♯]?5$/.test(t.interval));
  if (!fifthTone) return { root: stop(r.i, r.fret, chord.tones[0].label), fifth: null };
  const target = r.midi + ((fifthTone.pc - rootPc + 12) % 12);
  let best: { i: number; fret: number } | null = null;
  strings.forEach((open, i) => {
    const fret = target - open;
    if (i < r.i || fret < 0 || fret > maxFret + 2) return;
    if (!best || Math.abs(fret - r.fret) < Math.abs(best.fret - r.fret)) best = { i, fret };
  });
  const b = best as { i: number; fret: number } | null;
  return { root: stop(r.i, r.fret, chord.tones[0].label), fifth: b ? stop(b.i, b.fret, fifthTone.label) : null };
}

/** "G: root G on the E string, fret 3; fifth D on the A string, fret 5" */
export function describeRootFifth(chord: Chord, strings: number[]): string | null {
  const rf = rootAndFifth(chord, strings);
  if (!rf) return null;
  const at = (s: Stop) => `${s.note} on the ${s.string} string, ${s.fret === 0 ? 'open' : `fret ${s.fret}`}`;
  return `${chord.label}: root ${at(rf.root)}${rf.fifth ? `; fifth ${at(rf.fifth)}` : ''}`;
}
