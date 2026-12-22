import type { Chord } from './chords';
import { chordOnPc } from './chords';
import { mod12, noteLabel, pc } from './notes';
import type { Tuning } from './instruments';

/**
 * Playable voicings are searched, not looked up: for every hand position we
 * enumerate fret choices per string, keep the ones a hand can actually hold,
 * and rank them. This works for any chord, instrument and tuning.
 */

export interface VoicingNote {
  string: number; // index into tuning.strings (0 = physically lowest string position)
  fret: number;
  midi: number;
  pc: number;
  interval: string;
  label: string;
  finger: number; // 0 open, 1-4 fretting fingers
}

export interface Voicing {
  id: string;
  /** Per string, null = muted. */
  frets: (number | null)[];
  fingers: (number | null)[];
  notes: VoicingNote[];
  baseFret: number; // lowest fretted fret, or 1 for open shapes
  barre?: { fret: number; from: number; to: number };
  bassInterval: string;
  span: number;
  score: number;
  tags: string[];
}

export interface VoicingOptions {
  maxFret?: number;
  span?: number; // number of frets a hand covers, default 4
  limit?: number;
  /** Restrict to a hand-position window (inclusive fret range). */
  window?: [number, number];
  minStrings?: number;
  /** Require the chord root (or slash bass) as the lowest sounding note. Default true except re-entrant tunings. */
  rootInBass?: boolean;
}

export function findVoicings(chord: Chord, tuning: Tuning, opts: VoicingOptions = {}): Voicing[] {
  const strings = tuning.strings;
  const nStrings = strings.length;
  const maxFret = opts.maxFret ?? 15;
  const span = opts.span ?? 4;
  const limit = opts.limit ?? 8;
  const reentrant = strings.some((m, i) => i > 0 && m < strings[i - 1]);
  const rootInBass = opts.rootInBass ?? !reentrant;
  const tonePcs = new Map<number, (typeof chord.tones)[number]>();
  for (const t of chord.tones) if (!tonePcs.has(t.pc)) tonePcs.set(t.pc, t);
  const required = chord.tones.filter((t) => !t.optional).map((t) => t.pc);
  const bassPc = chord.bass ? pcOfNote(chord) : chord.tones[0].pc;
  if (!tonePcs.has(bassPc) && chord.bass) {
    tonePcs.set(bassPc, { interval: 'bass', note: chord.bass, id: '', label: noteLabel(chord.bass), pc: bassPc, optional: false });
  }
  const minStrings = opts.minStrings ?? Math.min(nStrings <= 4 ? 3 : 4, Math.max(3, required.length), nStrings);

  const found = new Map<string, Voicing>();
  const [wLo, wHi] = opts.window ?? [0, maxFret];

  for (let start = Math.max(1, wLo); start <= Math.min(maxFret, wHi); start++) {
    const top = Math.min(start + span - 1, maxFret, wHi);
    const allowOpen = start <= 5 && wLo === 0;
    const choices: (number | null)[][] = strings.map((open) => {
      const c: (number | null)[] = [null];
      if (allowOpen && tonePcs.has(mod12(open))) c.push(0);
      for (let f = start; f <= top; f++) if (tonePcs.has(mod12(open + f))) c.push(f);
      return c;
    });
    enumerate(choices, (frets) => {
      const v = evaluate(frets, strings, chord, tonePcs, required, bassPc, rootInBass, minStrings, span);
      if (!v) return;
      const prev = found.get(v.id);
      if (!prev || prev.score < v.score) found.set(v.id, v);
    });
  }

  // Power chords are played as compact two- or three-string shapes; fuller
  // versions are the exception. Everything else prefers fuller voicings.
  const compact = chord.quality.id === '5';
  const sounding = (v: Voicing) => v.frets.filter((f) => f !== null).length;
  // Idiomatic power-chord shape: three adjacent strings from a low root, all open or all fretted.
  const shapeCost = (v: Voicing) => {
    const idx = v.frets.map((f, i) => (f === null ? -1 : i)).filter((i) => i >= 0);
    const gaps = idx[idx.length - 1] - idx[0] + 1 - idx.length;
    const played = v.frets.filter((f): f is number => f !== null);
    const mixed = played.some((f) => f === 0) && played.some((f) => f > 0) ? 1 : 0;
    return Math.abs(idx.length - 3) * 100 + gaps * 10 + mixed * 5 + idx[0];
  };
  const all = [...found.values()].sort((a, b) => (compact ? shapeCost(a) - shapeCost(b) : 0) || b.score - a.score);
  const redundant = (v: Voicing, picked: Voicing[]) => picked.some((p) => (compact ? isSubsetVoicing(p, v) : isSubsetVoicing(v, p)));
  // Diversify: keep the best voicing per region of the neck, then fill.
  const picked: Voicing[] = [];
  const regionTaken = new Map<number, number>();
  for (const v of all) {
    const region = Math.floor(v.baseFret / 3);
    const n = regionTaken.get(region) ?? 0;
    if (n >= 1) continue;
    if (redundant(v, picked)) continue;
    picked.push(v);
    regionTaken.set(region, n + 1);
    if (picked.length >= limit) break;
  }
  for (const v of all) {
    if (picked.length >= limit) break;
    if (!picked.includes(v) && !redundant(v, picked)) picked.push(v);
  }
  picked.sort((a, b) => a.baseFret - b.baseFret || b.score - a.score);
  // The shape method books teach is always offered, first, when it fits the window.
  const std = opts.window || opts.minStrings ? null : standardShape(chord, tuning);
  if (std && Math.max(...std.frets.map((f) => f ?? 0)) <= maxFret) {
    const rest = picked.filter((v) => v.id !== std.id);
    return [std, ...rest].slice(0, limit);
  }
  return picked;
}

function pcOfNote(chord: Chord): number {
  const b = chord.bass!;
  return pc(b);
}

function enumerate(choices: (number | null)[][], visit: (frets: (number | null)[]) => void) {
  const cur: (number | null)[] = new Array(choices.length);
  const rec = (i: number) => {
    if (i === choices.length) return visit(cur.slice());
    for (const c of choices[i]) {
      cur[i] = c;
      rec(i + 1);
    }
  };
  rec(0);
}

function isSubsetVoicing(a: Voicing, b: Voicing): boolean {
  // a is a strict subset of b (same frets where a sounds, b sounds more strings)
  let fewer = false;
  for (let i = 0; i < a.frets.length; i++) {
    if (a.frets[i] === null) {
      if (b.frets[i] !== null) fewer = true;
      continue;
    }
    if (a.frets[i] !== b.frets[i]) return false;
  }
  return fewer;
}

function evaluate(
  frets: (number | null)[],
  strings: number[],
  chord: Chord,
  tonePcs: Map<number, Chord['tones'][number]>,
  required: number[],
  bassPc: number,
  rootInBass: boolean,
  minStrings: number,
  maxSpan: number,
  /** Allow one finger to cover adjacent strings at the same fret above the first barre (as in the A-shape major). */
  secondBarre = false,
): Voicing | null {
  const sounding = frets.map((f, i) => (f === null ? -1 : i)).filter((i) => i >= 0);
  if (sounding.length < minStrings) return null;

  // Sounding strings: one contiguous run with at most one interior muted string.
  const first = sounding[0];
  const last = sounding[sounding.length - 1];
  const interiorMutes = last - first + 1 - sounding.length;
  if (interiorMutes > 1) return null;

  const pcsPresent = new Set(sounding.map((i) => mod12(strings[i] + frets[i]!)));
  for (const r of required) if (!pcsPresent.has(r)) return null;

  const midis = sounding.map((i) => strings[i] + frets[i]!);
  const lowestMidi = Math.min(...midis);
  const lowestPc = mod12(lowestMidi);
  if (rootInBass && lowestPc !== bassPc) return null;

  const fretted = sounding.filter((i) => frets[i]! > 0);
  const fretValues = fretted.map((i) => frets[i]!);
  const minF = fretValues.length ? Math.min(...fretValues) : 0;
  const maxF = fretValues.length ? Math.max(...fretValues) : 0;
  const span = fretValues.length ? maxF - minF + 1 : 0;
  if (span > maxSpan) return null;

  // Fingering: a barre with finger 1 at the lowest fret if two or more strings share it
  // and no open string sits between them.
  const atMin = fretted.filter((i) => frets[i] === minF);
  let barre: Voicing['barre'];
  if (atMin.length >= 2) {
    const from = atMin[0];
    const to = atMin[atMin.length - 1];
    let ok = true;
    for (let i = from; i <= to; i++) if (frets[i] === 0) ok = false;
    // a barre also cannot sit under a muted interior string that would sound
    for (let i = from; i <= to; i++) if (frets[i] === null) ok = false;
    if (ok) barre = { fret: minF, from, to };
  }
  const fingers: (number | null)[] = frets.map((f) => (f === null ? null : f === 0 ? 0 : -1));
  let nextFinger = 1;
  if (barre) {
    for (let i = barre.from; i <= barre.to; i++) if (frets[i] === minF) fingers[i] = 1;
    nextFinger = 2;
  }
  const rest = fretted
    .filter((i) => fingers[i] === -1)
    .sort((a, b) => frets[a]! - frets[b]! || a - b);
  for (const [n, i] of rest.entries()) {
    const prev = rest[n - 1];
    if (secondBarre && prev !== undefined && frets[prev] === frets[i] && Math.abs(prev - i) === 1 && fingers[prev]! > 1) {
      fingers[i] = fingers[prev];
      continue;
    }
    const ideal = 1 + (frets[i]! - minF);
    const finger = Math.max(nextFinger, Math.min(ideal, 4));
    if (finger > 4) return null;
    fingers[i] = finger;
    nextFinger = finger + 1;
  }
  if (nextFinger > 5) return null;

  // Score
  const openCount = sounding.filter((i) => frets[i] === 0).length;
  const optionalCovered = chord.tones.filter((t) => t.optional && pcsPresent.has(t.pc)).length;
  const rootBass = lowestPc === chord.tones[0].pc;
  let score = sounding.length * 1.2;
  score += openCount * 0.7;
  score -= Math.max(0, span - 3) * 0.8;
  score -= interiorMutes * 1.5;
  score -= minF * 0.04;
  score += optionalCovered * 0.4;
  score += rootBass ? 2 : 0;
  score -= barre ? 0.3 : 0;
  // muted strings on the treble side are less idiomatic than on the bass side
  score -= (frets.length - 1 - last) * 0.6;

  const notes: VoicingNote[] = sounding.map((i) => {
    const midi = strings[i] + frets[i]!;
    const tone = tonePcs.get(mod12(midi))!;
    return {
      string: i,
      fret: frets[i]!,
      midi,
      pc: mod12(midi),
      interval: tone.interval,
      label: noteLabel(tone.note),
      finger: fingers[i] ?? 0,
    };
  });
  const bassTone = tonePcs.get(lowestPc)!;
  const tags: string[] = [];
  if (openCount > 0 && minF <= 4) tags.push('open');
  if (barre && barre.to - barre.from >= 3) tags.push('barre');
  if (sounding.length <= 4 && interiorMutes === 0 && openCount === 0) tags.push('compact');
  if (!rootBass) tags.push('inversion');

  return {
    id: frets.map((f) => (f === null ? 'x' : String(f))).join('-'),
    frets,
    fingers: fingers.map((f) => (f === -1 ? null : f)),
    notes,
    baseFret: fretValues.length ? minF : 1,
    barre,
    bassInterval: bassTone.interval,
    span,
    score,
    tags,
  };
}

/** Every position of a set of pitch classes on the neck. */
export interface NeckPosition {
  string: number;
  fret: number;
  midi: number;
  pc: number;
}

export function neckPositions(tuning: Tuning, frets: number, pcs: Set<number>): NeckPosition[] {
  const out: NeckPosition[] = [];
  tuning.strings.forEach((open, s) => {
    for (let f = 0; f <= frets; f++) {
      const midi = open + f;
      if (pcs.has(mod12(midi))) out.push({ string: s, fret: f, midi, pc: mod12(midi) });
    }
  });
  return out;
}

/**
 * Standard open shapes in standard guitar tuning, keyed by "rootPc:quality".
 * These are the shapes every method book teaches first; the engine's own
 * ranking prefers fuller or higher voicings, which suits exploring but not a
 * first lesson.
 */
const OPEN_SHAPES: Record<string, string> = {
  '0:maj': 'x32010', '2:maj': 'xx0232', '4:maj': '022100', '7:maj': '320003', '9:maj': 'x02220',
  '9:m': 'x02210', '4:m': '022000', '2:m': 'xx0231',
  '4:7': '020100', '9:7': 'x02020', '2:7': 'xx0212', '7:7': '320001', '0:7': 'x32310', '11:7': 'x21202',
  '0:maj7': 'x32000', '5:maj7': 'xx3210', '9:maj7': 'x02120', '2:maj7': 'xx0222', '7:maj7': '320002',
  '9:m7': 'x02010', '4:m7': '022030', '2:m7': 'xx0211',
  '9:sus2': 'x02200', '9:sus4': 'x02230', '2:sus2': 'xx0230', '2:sus4': 'xx0233', '4:sus4': '022200',
  '4:5': '022xxx', '9:5': 'x022xx', '2:5': 'xx023x',
  '0:add9': 'x32030', '7:6': '320000', '2:6': 'xx0202', '9:6': 'x02222',
};

/** Whether a chord has a standard open (first-position) guitar shape. */
export function hasOpenShape(rootPc: number, qualityId: string): boolean {
  return `${((rootPc % 12) + 12) % 12}:${qualityId}` in OPEN_SHAPES;
}

/** Method-book fingerings for the shapes above (1 index … 4 little, 0 open, x muted), keyed by shape. */
const OPEN_FINGERS: Record<string, string> = {
  x32010: 'x32010', xx0232: 'xx0132', '022100': '023100', '320003': '210003', x02220: 'x01230', x02210: 'x02310', '022000': '023000', xx0231: 'xx0231',
  '020100': '020100', x02020: 'x02030', xx0212: 'xx0213', '320001': '320001', x32310: 'x32410', x21202: 'x21304',
  x32000: 'x32000', xx3210: 'xx3210', x02120: 'x02130', xx0222: 'xx0111', '320002': '210003',
  x02010: 'x02010', '022030': '012030', xx0211: 'xx0211',
  x02200: 'x01200', x02230: 'x01230', xx0230: 'xx0130', xx0233: 'xx0134', '022200': '023400',
  '022xxx': '012xxx', x022xx: 'x012xx', xx023x: 'xx013x',
  x32030: 'x21030', '320000': '210000', xx0202: 'xx0102', x02222: 'x01111',
};

/** Fingerings for the barre grips, by quality and shape. */
const BARRE_FINGERS: Record<string, { E: string; A: string }> = {
  maj: { E: '134211', A: 'x1333x' },
  m: { E: '134111', A: 'x13421' },
  '7': { E: '131211', A: 'x13141' },
  m7: { E: '131111', A: 'x13121' },
  '5': { E: '134xxx', A: 'x134xx' },
};

/** E-shape (root on the 6th string) and A-shape (root on the 5th) barre grips. */
const BARRE: Record<string, { E: (number | null)[]; A: (number | null)[] }> = {
  maj: { E: [0, 2, 2, 1, 0, 0], A: [null, 0, 2, 2, 2, 0] },
  m: { E: [0, 2, 2, 0, 0, 0], A: [null, 0, 2, 2, 1, 0] },
  '7': { E: [0, 2, 0, 1, 0, 0], A: [null, 0, 2, 0, 2, 0] },
  m7: { E: [0, 2, 0, 0, 0, 0], A: [null, 0, 2, 0, 1, 0] },
  '5': { E: [0, 2, 2, null, null, null], A: [null, 0, 2, 2, null, null] },
};

const STANDARD = [40, 45, 50, 55, 59, 64];
const BARITONE = [50, 55, 59, 64];

/**
 * The first shapes every ukulele method teaches (G C E A), with their usual fingers: C with the ring finger,
 * Am with the middle, G as 1-3-2. Without these the generic finger rule gives the index to every single note.
 */
const UKE = [67, 60, 64, 69];
const UKE_SHAPES: Record<string, [string, string]> = {
  '0:maj': ['0003', '0003'], '2:maj': ['2220', '1230'], '5:maj': ['2010', '2010'], '7:maj': ['0232', '0132'],
  '9:maj': ['2100', '2100'], '10:maj': ['3211', '3211'],
  '9:m': ['2000', '2000'], '2:m': ['2210', '2310'], '4:m': ['0432', '0321'], '7:m': ['0231', '0231'],
  '0:7': ['0001', '0001'], '2:7': ['2223', '1112'], '4:7': ['1202', '1203'], '7:7': ['0212', '0213'], '9:7': ['0100', '0100'],
  '9:m7': ['0000', '0000'], '0:maj7': ['0002', '0002'],
};
const same = (a: (number | null)[], b: (number | null)[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The standard open or barre shape for a chord in standard guitar tuning, if there is one, with its method-book fingering. */
export function standardShape(chord: Chord, tuning: Tuning): Voicing | null {
  if (chord.bass) return null;
  // Behind a capo the hand plays the shape of the chord that many frets lower: D with a capo at 2 is the C shape.
  if (tuning.capo) {
    const capo = tuning.capo;
    const shape = standardShape(chordOnPc((chord.tones[0].pc - capo + 12) % 12, chord.quality, 'flats'), { ...tuning, capo: 0, strings: tuning.strings.map((m) => m - capo) });
    const v = shape && voicingAt(chord, tuning, shape.frets, { rootInBass: false });
    if (!shape || !v) return null;
    const fingers = shape.fingers;
    return { ...v, tags: [...new Set([...(v.tags ?? []), 'standard'])], fingers, notes: v.notes.map((n) => ({ ...n, finger: fingers?.[n.string] ?? n.finger })) };
  }
  const rootPc = chord.tones[0].pc;
  if (same(tuning.strings, UKE) || same(tuning.strings, [55, 60, 64, 69])) {
    const u = UKE_SHAPES[`${rootPc}:${chord.quality.id}`];
    const v = u && voicingAt(chord, tuning, [...u[0]].map(Number));
    if (!v) return null;
    const fingers = [...u[1]].map(Number);
    return { ...v, tags: [...new Set([...(v.tags ?? []), 'standard'])], fingers, notes: v.notes.map((n) => ({ ...n, finger: fingers[n.string] ?? n.finger })) };
  }
  // A baritone ukulele (D G B E) is the top four strings of a guitar, so it takes the guitar shape's top four
  // (C is 2010, G is 0003, D7 is 0212) with the same fingers, even though the root is then not always lowest.
  if (same(tuning.strings, BARITONE)) {
    const g = standardShape(chord, { ...tuning, strings: STANDARD });
    const frets = g?.frets.slice(2);
    if (!g || !frets || frets.every((f) => f === null)) return null;
    const v = voicingAt(chord, tuning, frets, { rootInBass: false });
    if (!v) return null;
    const fingers = g.fingers?.slice(2);
    if (!fingers) return { ...v, tags: [...new Set([...(v.tags ?? []), 'standard'])] };
    return { ...v, tags: [...new Set([...(v.tags ?? []), 'standard'])], fingers, notes: v.notes.map((n) => ({ ...n, finger: fingers[n.string] ?? n.finger })) };
  }
  if (!same(tuning.strings, STANDARD)) return null;
  const want: { frets: (number | null)[]; fingers?: string }[] = [];
  const open = OPEN_SHAPES[`${rootPc}:${chord.quality.id}`];
  if (open) want.push({ frets: [...open].map((ch) => (ch === 'x' ? null : Number(ch))), fingers: OPEN_FINGERS[open] });
  const grip = BARRE[chord.quality.id];
  if (grip) {
    const e = (rootPc - 4 + 12) % 12 || 12;
    const a = (rootPc - 9 + 12) % 12 || 12;
    const shift = (g: (number | null)[], f: number) => g.map((x) => (x === null ? null : x + f));
    // The A-shape major is usually played with a ring-finger barre and the top string left out.
    const aGrip = chord.quality.id === 'maj' ? [null, 0, 2, 2, 2, null] : grip.A;
    const fingers = BARRE_FINGERS[chord.quality.id];
    const both = [
      { frets: shift(grip.E, e), fingers: fingers?.E },
      { frets: shift(aGrip, a), fingers: fingers?.A },
    ];
    want.push(...both.sort((x, y) => Math.max(...x.frets.map((v) => v ?? 0)) - Math.max(...y.frets.map((v) => v ?? 0))));
  }
  for (const w of want) {
    const v = voicingAt(chord, tuning, w.frets);
    if (!v) continue;
    const tags = [...new Set([...(v.tags ?? []), 'standard'])];
    if (!w.fingers) return { ...v, tags };
    const fingers = [...w.fingers].map((ch) => (ch === 'x' ? null : Number(ch)));
    return { ...v, tags, fingers, notes: v.notes.map((n) => ({ ...n, finger: fingers[n.string] ?? n.finger })) };
  }
  return null;
}

/** The shape a teacher would show first: the standard shape on guitar, else the voicing with the lowest top fret. */
export function commonVoicing(chord: Chord, tuning: Tuning): Voicing | undefined {
  const std = standardShape(chord, tuning);
  if (std) return std;
  const vs = findVoicings(chord, tuning, { maxFret: 12, limit: 300 });
  const top = (v: Voicing) => Math.max(...v.frets.map((f) => f ?? 0));
  return [...vs].sort((a, b) => top(a) - top(b) || b.score - a.score)[0];
}

/** Evaluate one exact shape for a chord (null if it does not spell the chord or cannot be fingered). */
export function voicingAt(chord: Chord, tuning: Tuning, frets: (number | null)[], opts: { rootInBass?: boolean } = {}): Voicing | null {
  if (frets.length !== tuning.strings.length) return null;
  const tonePcs = new Map<number, (typeof chord.tones)[number]>();
  for (const t of chord.tones) if (!tonePcs.has(t.pc)) tonePcs.set(t.pc, t);
  const required = chord.tones.filter((t) => !t.optional).map((t) => t.pc);
  const bassPc = chord.bass ? pcOfNote(chord) : chord.tones[0].pc;
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  const span = fretted.length ? Math.max(4, Math.max(...fretted) - Math.min(...fretted) + 1) : 4;
  // A re-entrant tuning (a ukulele's high G) has no fixed lowest string, so the root need not be the lowest note.
  const reentrant = tuning.strings.some((m, i) => i > 0 && m < tuning.strings[i - 1]);
  return evaluate(frets, tuning.strings, chord, tonePcs, required, bassPc, opts.rootInBass ?? !reentrant, 2, span, true);
}
