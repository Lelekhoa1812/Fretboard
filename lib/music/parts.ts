import { parseChordSymbol } from '../theory/chords';
import { INSTRUMENT_BY_ID, getTuning, type Instrument, type Tuning } from '../theory/instruments';
import { mod12 } from '../theory/notes';
import type { PNote, Score, Track } from '../playground/score';

/**
 * A part for the instrument the learner plays, worked out by the app from a song's chords or a
 * melody, the way a teacher would write one out for each level:
 *
 * - piano: right hand and left hand (block chords that move as little as possible over a root,
 *   then root and fifth, broken octaves, and a flowing left hand);
 * - bass: roots on the downbeat, then on every beat, then root–fifth–octave, then a walking line;
 * - violin, viola, cello: one long bowed chord tone per chord, then two, then double stops on
 *   neighbouring strings, then broken chords across the strings; a melody gets string and finger.
 *
 * Guitar and ukulele keep their own chord shapes and picking patterns (lib/music/tab.ts). Nothing
 * here comes from the model: it gives chords or pitches, and every note is placed by this code.
 */

export type PartLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert';
export const PART_LEVELS: PartLevel[] = ['beginner', 'intermediate', 'advanced', 'expert'];

/** Where each instrument's part sits: comfortable first-position ranges for learners. */
const RANGE: Record<Instrument['id'], [number, number]> = {
  guitar: [40, 76],
  ukulele: [60, 81],
  bass4: [28, 55],
  bass5: [23, 55],
  violin: [55, 83],
  viola: [48, 76],
  cello: [36, 62],
  piano: [21, 108],
};

export const partRange = (id: string): [number, number] => RANGE[id as Instrument['id']] ?? [40, 76];

/** Families that get a part from here rather than guitar-style shapes and picking. */
export function needsPart(id: string): boolean {
  const inst = INSTRUMENT_BY_ID.get(id as Instrument['id']);
  return !!inst && (inst.family !== 'fretted' || id === 'bass4' || id === 'bass5');
}

/** Finger that stops a string this many semitones above open, in first position. */
export function fingerFor(id: string, fret: number): number {
  if (fret <= 0) return 0;
  if (id === 'cello' || id === 'bass4' || id === 'bass5') return fret <= 2 ? 1 : fret === 3 ? 2 : fret === 4 ? 3 : 4;
  // Violin and viola, first position: 1 a tone up, 2 low or high, 3 a fourth up (high 3 for the
  // sharp: G-sharp on the D string), 4 a fifth up (the next open string's note).
  return fret <= 2 ? 1 : fret <= 4 ? 2 : fret <= 6 ? 3 : 4;
}

interface ChordSpan {
  symbol: string;
  at: number;
  beats: number;
  root: number;
  pcs: number[];
}

/** Chords one after another; a chord's beats default to one bar. */
function spans(chords: Array<{ chord: string; beats?: number }>, bar: number): ChordSpan[] {
  const out: ChordSpan[] = [];
  let at = 0;
  for (const c of chords) {
    const p = parseChordSymbol(c.chord);
    const beats = c.beats && c.beats > 0 ? c.beats : bar;
    if (p) out.push({ symbol: p.symbol, at, beats, root: p.tones[0].pc, pcs: [...new Set(p.tones.map((t) => t.pc))] });
    at += beats;
  }
  return out;
}

/** The pitch of a pitch class nearest to a target, inside a range. */
function nearest(pc: number, target: number, lo: number, hi: number): number {
  let best = -1;
  for (let m = lo; m <= hi; m++) if (mod12(m) === pc && (best < 0 || Math.abs(m - target) < Math.abs(best - target))) best = m;
  return best < 0 ? lo + mod12(pc - lo) : best;
}

/** A root in the bass register, kept within a range. */
function rootIn(pc: number, lo: number, hi: number): number {
  let m = lo + mod12(pc - lo);
  if (m > hi) m -= 12;
  return m;
}

/** Close-position chords that move as little as possible from one to the next, around middle C. */
function leadChords(list: ChordSpan[], lo = 55, hi = 79, start = 64): number[][] {
  let prev: number[] | null = null;
  return list.map((c) => {
    const tones = c.pcs.slice(0, 4);
    let best: number[] = [];
    let cost = Infinity;
    for (let inv = 0; inv < tones.length; inv++) {
      for (let base = lo; base <= hi - 12; base++) {
        if (mod12(base) !== tones[inv]) continue;
        const v = [base];
        for (let k = 1; k < tones.length; k++) {
          let m = base + mod12(tones[(inv + k) % tones.length] - base);
          while (m <= v[k - 1]) m += 12;
          v.push(m);
        }
        if (v[v.length - 1] > hi) continue;
        const centre = v.reduce((a, b) => a + b, 0) / v.length;
        const move = prev ? v.reduce((s, m, i) => s + Math.abs(m - (prev![Math.min(i, prev!.length - 1)] ?? m)), 0) : Math.abs(centre - start) * 2;
        if (move < cost) {
          cost = move;
          best = v;
        }
      }
    }
    prev = best;
    return best;
  });
}

/** Repeat a rhythm (offsets and lengths in beats) across a chord's span, bar by bar. */
function across(c: ChordSpan, bar: number, rhythm: Array<[number, number]>, make: (i: number, at: number, dur: number) => void) {
  for (let b = 0; b < c.beats; b += bar) {
    const room = Math.min(bar, c.beats - b);
    rhythm.forEach(([o, d], i) => {
      if (o < room) make(i, c.at + b + o, Math.min(d, room - o));
    });
  }
}

function pianoChords(list: ChordSpan[], level: PartLevel, bar: number): PNote[] {
  const out: PNote[] = [];
  const rh = leadChords(list);
  const three = bar === 3;
  list.forEach((c, i) => {
    const chord = level === 'beginner' ? rh[i].slice(0, 3) : rh[i];
    const r = rootIn(c.root, 41, 52);
    const fifth = r + 7;
    // Right hand
    const rr: Array<[number, number]> =
      level === 'beginner' ? [[0, bar]]
      : level === 'intermediate' ? (three ? [[0, 1], [1, 1], [2, 1]] : [[0, 2], [2, 2]])
      : level === 'advanced' ? (three ? [[0, 2], [2, 1]] : [[0, 1.5], [1.5, 2.5]])
      : three ? [[0, 1], [1, 1], [2, 1]] : [[0, 1.5], [1.5, 1], [2.5, 1.5]];
    across(c, bar, rr, (_k, at, dur) => chord.forEach((m) => out.push({ midi: m, start: at, dur, track: 0 })));
    // Left hand
    const lr: Array<[number, number, number]> =
      level === 'beginner' ? [[0, bar, r]]
      : level === 'intermediate' ? (three ? [[0, 3, r]] : [[0, 2, r], [2, 2, fifth]])
      : level === 'advanced' ? (three ? [[0, 1, r], [1, 1, fifth], [2, 1, r + 12]] : [[0, 1, r], [1, 1, fifth], [2, 1, r + 12], [3, 1, fifth]])
      : three ? [[0, 0.5, r], [0.5, 0.5, fifth], [1, 0.5, r + 12], [1.5, 0.5, r + 16 - (c.pcs.includes(mod12(c.root + 3)) ? 1 : 0)], [2, 0.5, r + 12], [2.5, 0.5, fifth]]
      : [[0, 0.5, r], [0.5, 0.5, fifth], [1, 0.5, r + 12], [1.5, 0.5, r + 16 - (c.pcs.includes(mod12(c.root + 3)) ? 1 : 0)], [2, 0.5, r + 12], [2.5, 0.5, fifth], [3, 1, r + 12]];
    across(c, bar, lr.map(([o, d]) => [o, d]), (k, at, dur) => out.push({ midi: lr[k][2], start: at, dur, track: 1 }));
  });
  return out;
}

function bassLine(list: ChordSpan[], level: PartLevel, bar: number, lo: number, hi: number): number[][] {
  // [start offset within the chord, length, midi] triples are flattened by the caller.
  const out: number[][] = [];
  list.forEach((c, i) => {
    const r = rootIn(c.root, Math.max(lo, 28), Math.max(lo, 28) + 11);
    const fifth = r + 7 <= hi ? r + 7 : r - 5;
    const third = r + (c.pcs.includes(mod12(c.root + 3)) && !c.pcs.includes(mod12(c.root + 4)) ? 3 : 4);
    const next = list[i + 1];
    const nextRoot = next ? rootIn(next.root, Math.max(lo, 28), Math.max(lo, 28) + 11) : r;
    const approach = nextRoot > r ? nextRoot - 1 : nextRoot + 1;
    const pattern: Array<[number, number, number]> =
      level === 'beginner' ? [[0, bar, r]]
      : level === 'intermediate' ? (bar === 3 ? [[0, 2, r], [2, 1, fifth]] : [[0, 1, r], [1, 1, r], [2, 1, fifth], [3, 1, fifth]])
      : level === 'advanced' ? (bar === 3 ? [[0, 1, r], [1, 1, fifth], [2, 1, r + 12 <= hi ? r + 12 : r]] : [[0, 1, r], [1, 1, fifth], [2, 1, r + 12 <= hi ? r + 12 : third], [3, 1, fifth]])
      : bar === 3 ? [[0, 1, r], [1, 1, third], [2, 1, fifth]] : [[0, 1, r], [1, 1, third], [2, 1, fifth], [3, 1, approach]];
    for (let b = 0; b < c.beats; b += bar) {
      const room = Math.min(bar, c.beats - b);
      const last = b + bar >= c.beats;
      for (const [o, d, m] of pattern) {
        if (o >= room) continue;
        // The approach note leads into the next chord only on the chord's last bar.
        const midi = level === 'expert' && o === 3 && !last ? fifth : m;
        out.push([c.at + b + o, Math.min(d, room - o), midi]);
      }
    }
  });
  return out;
}

/** Where a string player stops a note: the lowest fret on the highest string that can play it. */
function place(midi: number, t: Tuning, maxFret = 7): { string: number; fret: number } | null {
  let best: { string: number; fret: number } | null = null;
  t.strings.forEach((open, s) => {
    const f = midi - open;
    if (f >= 0 && f <= maxFret && (!best || f < best.fret)) best = { string: s, fret: f };
  });
  return best;
}

function bowedChords(list: ChordSpan[], level: PartLevel, bar: number, id: string, t: Tuning): PNote[] {
  const [lo, hi] = partRange(id);
  const out: PNote[] = [];
  const opens = new Set(t.strings.map(mod12));
  let prev = Math.round((lo + hi) / 2);
  const pick = (c: ChordSpan, target: number, preferOpen: boolean) => {
    let best = -1;
    let cost = Infinity;
    for (let m = lo; m <= hi; m++) {
      if (!c.pcs.includes(mod12(m))) continue;
      const open = t.strings.includes(m);
      const k = Math.abs(m - target) - (preferOpen && open ? 3 : 0) + (m === rootIn(c.root, lo, hi) ? -0.5 : 0);
      if (k < cost) {
        cost = k;
        best = m;
      }
    }
    return best;
  };
  const push = (m: number, at: number, dur: number) => {
    const p = place(m, t);
    out.push({ midi: m, start: at, dur, track: 0, ...(p ? { string: p.string, fret: p.fret } : {}) });
  };
  for (const c of list) {
    if (level === 'beginner') {
      across(c, bar, [[0, bar]], (_k, at, dur) => {
        const m = pick(c, prev, true);
        push(m, at, dur);
        prev = m;
      });
    } else if (level === 'intermediate') {
      across(c, bar, bar === 3 ? [[0, 2], [2, 1]] : [[0, 2], [2, 2]], (k, at, dur) => {
        const m = k === 0 ? pick(c, prev, opens.has(c.root)) : pick({ ...c, pcs: c.pcs.filter((x) => x !== mod12(prev)) }, prev + 3, false);
        push(m, at, dur);
        prev = m;
      });
    } else if (level === 'advanced') {
      // Double stops: two chord tones on neighbouring strings, both within first position.
      across(c, bar, bar === 3 ? [[0, 3]] : [[0, 2], [2, 2]], (_k, at, dur) => {
        let best: [number, number] | null = null;
        let cost = Infinity;
        for (let s = 0; s + 1 < t.strings.length; s++)
          for (let f1 = 0; f1 <= 7; f1++)
            for (let f2 = 0; f2 <= 7; f2++) {
              const a = t.strings[s] + f1;
              const b = t.strings[s + 1] + f2;
              if (!c.pcs.includes(mod12(a)) || !c.pcs.includes(mod12(b)) || mod12(a) === mod12(b) || Math.abs(f1 - f2) > 3 || b <= a) continue;
              const k = Math.abs(b - prev) + (f1 + f2) * 0.2;
              if (k < cost) {
                cost = k;
                best = [a, b];
              }
            }
        if (!best) return push(pick(c, prev, true), at, dur);
        const [a, b] = best;
        const pa = place(a, t);
        const s = t.strings.findIndex((o, i) => i === (pa ? pa.string : 0));
        out.push({ midi: a, start: at, dur, track: 0, string: s, fret: a - t.strings[s] });
        out.push({ midi: b, start: at, dur, track: 0, string: s + 1, fret: b - t.strings[s + 1] });
        prev = b;
      });
    } else {
      // Broken chords across the strings, one chord tone a beat, rising.
      across(c, bar, Array.from({ length: bar }, (_, k) => [k, 1] as [number, number]), (k, at, dur) => {
        const r = pick(c, k === 0 ? prev - 4 : prev + 3, k === 0);
        const m = k === 0 ? r : pick({ ...c, pcs: c.pcs }, prev + 3 + (k > 1 ? 1 : 0), false);
        push(m, at, dur);
        prev = m;
      });
    }
  }
  return out;
}

function track(id: number, name: string, inst: string, tuning = 'standard'): Track {
  const i = INSTRUMENT_BY_ID.get(inst as Instrument['id']);
  return { id, name, voice: i?.voice ?? 'piano', instrument: inst, tuning: i?.tunings.some((t) => t.id === tuning) ? tuning : (i?.tunings[0].id ?? 'standard') };
}

export interface PartOptions {
  title: string;
  bpm: number;
  meter: [number, number];
  tuning?: string;
}

/** The part a level plays for a run of chords (one per bar unless beats says otherwise). */
export function chordPart(chords: Array<{ chord: string; beats?: number }>, instrument: string, level: PartLevel, o: PartOptions): Score {
  const bar = (o.meter[0] * 4) / o.meter[1];
  const list = spans(chords, bar);
  const t = getTuning(instrument, o.tuning ?? 'standard');
  const inst = INSTRUMENT_BY_ID.get(instrument as Instrument['id']);
  if (instrument === 'piano' || !inst) {
    return { title: o.title, bpm: o.bpm, meter: o.meter, tracks: [track(0, 'Right hand', 'piano'), track(1, 'Left hand', 'piano')], notes: pianoChords(list, level, bar) };
  }
  if (instrument === 'bass4' || instrument === 'bass5') {
    const [lo, hi] = partRange(instrument);
    const notes = bassLine(list, level, bar, lo, hi).map(([start, dur, midi]) => {
      const p = place(midi, t, 12);
      return { midi, start, dur, track: 0, ...(p ? { string: p.string, fret: p.fret } : {}) };
    });
    return { title: o.title, bpm: o.bpm, meter: o.meter, tracks: [track(0, 'Bass', instrument, o.tuning)], notes };
  }
  // Bowed strings play a line over the chords; the app adds the chords on piano to play along with.
  const line = bowedChords(list, level, bar, instrument, t);
  const backing = pianoChords(list, 'beginner', bar).map((n) => ({ ...n, track: 1 }));
  return {
    title: o.title,
    bpm: o.bpm,
    meter: o.meter,
    tracks: [track(0, inst.name, instrument, o.tuning), { ...track(1, 'Piano (the app plays)', 'piano') }],
    notes: [...line, ...backing],
  };
}

/**
 * A melody for the instrument: moved by octaves into its range, with string and finger for strings.
 * Piano gets a left hand from the chords when there are any.
 */
export function melodyPart(
  melody: Array<{ midi: number | null; beats: number }>,
  chords: Array<{ chord: string; beats?: number }> | undefined,
  instrument: string,
  level: PartLevel,
  o: PartOptions,
): Score | { error: string } {
  const bar = (o.meter[0] * 4) / o.meter[1];
  const [lo0, hi0] = instrument === 'piano' ? [60, 84] : partRange(instrument);
  const sounding = melody.filter((n) => n.midi !== null).map((n) => n.midi!);
  if (!sounding.length) return { error: 'The melody has no notes.' };
  let shift = 0;
  let fit = -1;
  for (const k of [0, -12, 12, -24, 24]) {
    const f = sounding.filter((m) => m + k >= lo0 && m + k <= hi0).length;
    if (f > fit) {
      fit = f;
      shift = k;
    }
  }
  const t = getTuning(instrument, o.tuning ?? 'standard');
  const notes: PNote[] = [];
  let at = 0;
  let folded = 0;
  for (const n of melody) {
    if (n.midi !== null) {
      let m = n.midi + shift;
      while (m < lo0) m += 12;
      while (m > hi0) m -= 12;
      if (m !== n.midi + shift) folded++;
      const p = instrument === 'piano' ? null : place(m, t, instrument.startsWith('bass') ? 12 : 7);
      notes.push({ midi: m, start: at, dur: n.beats, track: 0, ...(p ? { string: p.string, fret: p.fret } : {}) });
    }
    at += n.beats;
  }
  if (folded > sounding.length / 3) return { error: `Too many notes fall outside the ${INSTRUMENT_BY_ID.get(instrument as Instrument['id'])?.name.toLowerCase() ?? 'instrument'}'s range in different octaves. Write the melody in one octave.` };
  const inst = INSTRUMENT_BY_ID.get(instrument as Instrument['id']);
  const name = instrument === 'piano' ? 'Right hand' : inst?.name ?? 'Melody';
  const tracks: Track[] = [track(0, name, instrument === 'piano' ? 'piano' : instrument, o.tuning)];
  if (chords?.length) {
    const list = spans(chords, bar);
    const acc = pianoChords(list, instrument === 'piano' ? (level === 'expert' ? 'advanced' : level) : 'beginner', bar);
    if (instrument === 'piano') notes.push(...acc.filter((n) => n.track === 1));
    else {
      tracks.push(track(1, 'Piano (the app plays)', 'piano'));
      notes.push(...acc.map((n) => ({ ...n, track: 1 })));
    }
    if (instrument === 'piano') tracks.push(track(1, 'Left hand', 'piano'));
  }
  return { title: o.title, bpm: o.bpm, meter: o.meter, tracks, notes };
}

/** Plain facts about a part for the coach to teach from: what each track plays, in words. */
export function partFacts(s: Score, instrument: string, spelling: 'sharps' | 'flats' = 'flats'): { tracks: string[]; range: string; positions?: string; fingers?: string; opening?: string } {
  // Notes are spelt as the song's key spells them: G♯ in B major, A♭ in E♭.
  const names = spelling === 'sharps' ? ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] : ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const name = (m: number) => `${names[mod12(m)]}${Math.floor(m / 12) - 1}`;
  const tracks = s.tracks.map((t) => {
    const ns = s.notes.filter((n) => n.track === t.id);
    if (!ns.length) return `${t.name}: no notes`;
    const lo = Math.min(...ns.map((n) => n.midi));
    const hi = Math.max(...ns.map((n) => n.midi));
    const chords = new Set(ns.map((n) => n.start)).size < ns.length;
    return `${t.name}: ${ns.length} notes from ${name(lo)} to ${name(hi)}${chords ? ', with chords' : ''}`;
  });
  const all = s.notes.filter((n) => n.track === 0);
  const range = all.length ? `${name(Math.min(...all.map((n) => n.midi)))}–${name(Math.max(...all.map((n) => n.midi)))}` : '';
  const inst = INSTRUMENT_BY_ID.get(instrument as Instrument['id']);
  if (inst && inst.family !== 'keyboard') {
    const t = getTuning(instrument, 'standard');
    const strings = t.strings.map((m) => ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][mod12(m)]);
    const used = [...new Set(all.filter((n) => n.string !== undefined).map((n) => strings[n.string!]))];
    const maxFret = Math.max(0, ...all.map((n) => n.fret ?? 0));
    const fingers = [...new Set(all.filter((n) => n.fret !== undefined).map((n) => fingerFor(instrument, n.fret!)))].sort();
    return {
      tracks,
      range,
      positions: `strings used: ${used.join(', ') || 'none'}; ${maxFret <= 7 ? 'all in first position' : `up to ${maxFret} semitones above the open string`}`,
      fingers: inst.family === 'bowed' ? `fingers used: ${fingers.map((f) => (f === 0 ? 'open strings' : String(f))).join(', ')}` : undefined,
      // The card's own first notes, in the order played: what the coach names when it walks through the part.
      opening: inst.family === 'fretted'
        ? `first notes in order: ${[...all].sort((a, b) => a.start - b.start).slice(0, 8).filter((n) => n.string !== undefined).map((n) => `${name(n.midi).replace(/-?\d+$/, '')} (${strings[n.string!]} string, ${n.fret ? `fret ${n.fret}` : 'open'})`).join(', ')}`
        // A bowed part's first notes with octave, string and finger: where the learner starts is read from here, never guessed.
        : `first notes in order: ${[...all].sort((a, b) => a.start - b.start).slice(0, 8).filter((n) => n.string !== undefined).map((n) => { const f = fingerFor(instrument, n.fret ?? 0); return `${name(n.midi)} (${strings[n.string!]} string, ${f === 0 ? 'open' : `finger ${f}`})`; }).join(', ')}`,
    };
  }
  if (instrument === 'piano') return { tracks, range, opening: pianoOpening(s, name) };
  return { tracks, range };
}

/**
 * The right hand's first chords as the card plays them, each with its keys, its inversion over the left hand's
 * root and the usual fingers (1 3 5 for root position and second inversion, 1 2 5 for first inversion), and the
 * left hand's note under it: what the coach names, so it never calls a voice-led inversion "root position".
 */
function pianoOpening(s: Score, name: (m: number) => string): string | undefined {
  const starts = [...new Set(s.notes.filter((n) => n.track === 0).map((n) => n.start))].sort((a, b) => a - b);
  const out: string[] = [];
  let prev = '';
  for (const at of starts) {
    const rh = s.notes.filter((n) => n.track === 0 && n.start === at).map((n) => n.midi).sort((a, b) => a - b);
    const lh = s.notes.filter((n) => n.track === 1 && n.start === at).map((n) => n.midi).sort((a, b) => a - b)[0];
    if (rh.length < 3) continue;
    const keys = rh.map(name).join(' ');
    if (keys === prev) continue;
    prev = keys;
    const pcs = new Set(rh.map(mod12));
    const root = lh !== undefined && pcs.has(mod12(lh)) ? mod12(lh) : null;
    const gap = mod12(rh[0] - (root ?? rh[0]));
    const shape = root === null ? '' : gap === 0 ? 'root position' : gap === 3 || gap === 4 ? 'first inversion' : gap >= 5 && gap <= 8 ? 'second inversion' : '';
    const fingers = rh.length === 3 ? (rh[2] - rh[1] >= 5 ? '1 2 5' : '1 3 5') : null;
    out.push(`${keys}${shape ? ` (${shape}${fingers ? `, fingers ${fingers}` : ''})` : fingers ? ` (fingers ${fingers})` : ''}${lh !== undefined ? ` over ${name(lh)} in the left hand` : ''}`);
    if (out.length >= 6) break;
  }
  return out.length ? `right-hand chords in order: ${out.join('; ')}` : undefined;
}
