import { parseChordSymbol } from '../theory/chords';
import { mod12 } from '../theory/notes';

/**
 * Checks on the harmony a source gives, so the coach can say how far to trust it:
 * whether two chord sheets are the same song once capo and key are allowed for,
 * what key a sheet's chords point to and how well they sit in it, and what key a
 * note-for-note tab is really in.
 */

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Pitch classes of a chord symbol, root first. */
export function chordPcs(symbol: string): number[] | null {
  const c = parseChordSymbol(symbol);
  return c ? [...new Set(c.tones.map((t) => t.pc))] : null;
}

/** A chord reduced to root and triad colour, so G7 and G agree, and Em7 and Em. */
function core(symbol: string): { root: number; kind: string } | null {
  const c = parseChordSymbol(symbol);
  if (!c) return null;
  const pcs = new Set(c.tones.map((t) => mod12(t.pc - c.tones[0].pc)));
  const kind = pcs.has(3) && pcs.has(6) && !pcs.has(7) ? 'dim' : pcs.has(3) ? 'm' : pcs.has(4) && pcs.has(8) && !pcs.has(7) ? 'aug' : pcs.has(4) ? '' : 'sus';
  return { root: c.tones[0].pc, kind };
}

const coreSet = (chords: string[], shift = 0) =>
  new Set(
    chords
      .map(core)
      .filter((x): x is NonNullable<typeof x> => !!x)
      .map((x) => `${mod12(x.root + shift)}${x.kind}`),
  );

/**
 * Whether two sheets give the same harmony: the same chords, or the same chords moved to
 * another key (one sheet written with a capo, the other without). `shift` is the semitones
 * that take the first sheet's chords to the second's.
 */
export function sameHarmony(a: string[], b: string[], min = 0.6): { agree: boolean; shift: number; overlap: number } {
  const B = coreSet(b);
  let best = { agree: false, shift: 0, overlap: 0 };
  for (let s = 0; s < 12; s++) {
    const A = coreSet(a, s);
    const shared = [...A].filter((x) => B.has(x)).length;
    const overlap = shared / Math.max(A.size, B.size, 1);
    // Shift 0 wins a tie: the same chords as written beat the same chords moved.
    if (overlap > best.overlap + (s === 0 ? -1 : 1e-9)) best = { agree: overlap >= min, shift: s, overlap };
  }
  return best;
}

export interface KeyGuess {
  tonic: number;
  mode: 'major' | 'minor';
  /** Share of chords that sit wholly in the key (borrowed and secondary chords lower it). */
  fit: number;
  label: string;
}

const label = (tonic: number, mode: 'major' | 'minor') => `${NAMES[mod12(tonic)]}${mode === 'minor' ? ' minor' : ' major'}`;

/**
 * The key a chord sequence points to: the major scale that holds most of its chords,
 * then major or its relative minor by which tonic chord the song leans on (first, last, most used).
 */
export function keyOfChords(sequence: string[]): KeyGuess | null {
  const chords = sequence.map((s) => ({ s, pcs: chordPcs(s), core: core(s) })).filter((x) => x.pcs && x.core) as Array<{ s: string; pcs: number[]; core: { root: number; kind: string } }>;
  if (chords.length < 2) return null;
  let best: { t: number; fit: number; lean: number } | null = null;
  for (let t = 0; t < 12; t++) {
    const scale = new Set(MAJOR.map((d) => mod12(t + d)));
    // The raised seventh of the relative minor (E major in A minor) is at home too, but only when that
    // minor's tonic chord is in the song: without it the major V is a borrowed chord like any other.
    const harmonic = new Set([...scale, mod12(t + 8)]);
    const minorHome = chords.some((c) => c.core.root === mod12(t + 9) && c.core.kind === 'm');
    const inKey = chords.filter((c) => c.pcs.every((p) => scale.has(p)) || (minorHome && c.core.root === mod12(t + 4) && c.pcs.every((p) => harmonic.has(p)))).length;
    const fit = inKey / chords.length;
    const tonicHits = chords.filter((c) => (c.core.root === t && c.core.kind === '') || (c.core.root === mod12(t + 9) && c.core.kind === 'm')).length;
    if (!best || fit > best.fit + 1e-9 || (Math.abs(fit - best.fit) < 1e-9 && tonicHits > best.lean)) best = { t, fit, lean: tonicHits };
  }
  const t = best!.t;
  const weight = (root: number, kind: string) =>
    chords.reduce((n, c, i) => n + (c.core.root === root && c.core.kind === kind ? 1 + (i === 0 ? 1.5 : 0) + (i === chords.length - 1 ? 1.5 : 0) : 0), 0);
  // Chord counts alone cannot tell a key from its relative minor (both share their chords), so cadences
  // count too: each V to I (G to C) for major, each V to i (E or E7 to Am) for minor. On a tie, the chord
  // the song starts on decides.
  const is = (c: (typeof chords)[number], root: number, kind: string) => c.core.root === mod12(root) && c.core.kind === kind;
  const cadences = (v: number, i: number, kind: string) => chords.reduce((n, c, k) => n + (k > 0 && is(chords[k - 1], v, '') && is(c, i, kind) ? 1 : 0), 0);
  const minorWeight = weight(mod12(t + 9), 'm') + cadences(t + 4, t + 9, 'm');
  const majorWeight = weight(t, '') + cadences(t + 7, t, '');
  const opens = chords[0].core;
  const minor = minorWeight > majorWeight || (minorWeight === majorWeight && opens.root === mod12(t + 9) && opens.kind === 'm');
  const tonic = minor ? mod12(t + 9) : t;
  return { tonic, mode: minor ? 'minor' : 'major', fit: best!.fit, label: label(tonic, minor ? 'minor' : 'major') };
}

// Krumhansl–Kessler key profiles.
const PROFILE = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

function corr(a: number[], b: number[]) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let n = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    n += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? n / Math.sqrt(da * db) : 0;
}

/** The key notes are in, by how long each pitch class sounds (Krumhansl–Schmuckler). */
export function keyOfNotes(notes: Array<{ midi: number; beats?: number }>): (Omit<KeyGuess, 'fit'> & { strength: number }) | null {
  if (notes.length < 16) return null;
  const hist = Array(12).fill(0);
  for (const n of notes) hist[mod12(n.midi)] += Math.max(0.25, Math.min(4, n.beats ?? 1));
  let best: { tonic: number; mode: 'major' | 'minor'; strength: number } | null = null;
  for (const mode of ['major', 'minor'] as const)
    for (let t = 0; t < 12; t++) {
      const r = corr(hist, PROFILE[mode].map((_, i) => PROFILE[mode][mod12(i - t)]));
      if (!best || r > best.strength) best = { tonic: t, mode, strength: r };
    }
  return best ? { ...best, label: label(best.tonic, best.mode) } : null;
}

/** Whether two keys are the same, or relatives (C major and A minor share their notes). */
export function keysMatch(a: { tonic: number; mode: 'major' | 'minor' }, b: { tonic: number; mode: 'major' | 'minor' }): 'same' | 'relative' | null {
  if (a.tonic === b.tonic && a.mode === b.mode) return 'same';
  const rel = (k: typeof a) => (k.mode === 'major' ? k.tonic : mod12(k.tonic + 3));
  return rel(a) === rel(b) ? 'relative' : null;
}

const SYMBOL = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Degrees by semitones from the tonic. A minor key counts its own scale (III, VI, VII), a major one flats the rest.
const NUMERAL_MAJOR = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♭V', 'V', '♭VI', 'VI', '♭VII', 'VII'];
const NUMERAL_MINOR = ['I', '♭II', 'II', 'III', '♯III', 'IV', '♭V', 'V', 'VI', '♯VI', 'VII', '♯VII'];

/**
 * Each chord of a song as a Roman numeral in its key ("G" in D major is IV, "Am" in C is vi). The key is the
 * one the sheet's shapes sit in, so a capo does not change a numeral. Lower case is a minor or diminished
 * chord; a seventh or other extension is kept ("A7" is V7). The coach copies these rather than working them out.
 */
export function numeralsOf(chords: string[], key: { tonic: number; minor: boolean }): Record<string, string> {
  const table = key.minor ? NUMERAL_MINOR : NUMERAL_MAJOR;
  const out: Record<string, string> = {};
  for (const symbol of chords) {
    const c = core(symbol);
    if (!c || symbol in out) continue;
    let n = table[mod12(c.root - key.tonic)];
    if (c.kind === 'm' || c.kind === 'dim') n = n.replace(/[IV]+/, (r) => r.toLowerCase());
    const rest = symbol.replace(/\/.*$/, '').replace(/^[A-G][#b♯♭]?/, '').replace(/^(?:m(?!aj)|min)/, '');
    out[symbol] = n + (c.kind === 'dim' ? '°' : '') + rest.replace(/^dim/, '');
  }
  return out;
}

/**
 * The key a song sounds in, as a chord symbol ("F#m"). Sheets name the key either as it sounds or as the
 * shapes under the capo, so with a capo it is worked out from the chords when they sit clearly in one key.
 */
export function soundingKey(chords: string[], capo: number | undefined, stated: string | undefined): string | undefined {
  const shapes = keyOfChords(chords);
  if (shapes && shapes.fit >= 0.75 && (capo || !stated)) {
    let tonic = shapes.tonic;
    let minor = shapes.mode === 'minor';
    // The same chords fit a major key and its relative minor (Am G C F: C major or A minor). A stated key
    // settles which: if it names the shapes' key or its relative, keep its tonic and mode; if it already names
    // the sounding key, it stands.
    const m = stated?.trim().match(/^([A-G])([#b♯♭]?)\s*(m(?!aj)|min|minor)?/i);
    if (m) {
      const pcOf = (l: string, acc: string) => mod12({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[l.toUpperCase() as 'C'] + (/[#♯]/.test(acc) ? 1 : /[b♭]/.test(acc) ? -1 : 0));
      const sp = pcOf(m[1], m[2]);
      const sMinor = !!m[3];
      const majorOf = (pc: number, isMinor: boolean) => mod12(isMinor ? pc + 3 : pc);
      if (majorOf(sp, sMinor) === majorOf(tonic, minor)) { tonic = sp; minor = sMinor; }
      else if (capo && majorOf(mod12(sp - capo), sMinor) === majorOf(tonic, minor)) return stated;
    }
    return `${SYMBOL[mod12(tonic + (capo ?? 0))]}${minor ? 'm' : ''}`;
  }
  return stated;
}
