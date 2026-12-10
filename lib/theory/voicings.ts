import type { Chord } from './chords';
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
  return picked.sort((a, b) => a.baseFret - b.baseFret || b.score - a.score);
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
  for (const i of rest) {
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
