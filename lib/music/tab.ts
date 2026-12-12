import { identifyChord, parseChordSymbol } from '../theory/chords';
import type { Tuning } from '../theory/instruments';
import { mod12, parseInterval, parseNote, pc } from '../theory/notes';
import { commonVoicing, findVoicings, type Voicing } from '../theory/voicings';

/**
 * Tab from music: melodies placed on strings with the least hand movement, and
 * fingerstyle accompaniment built from the standard chord shapes. Everything
 * the tab card shows and plays comes from here, so a fret number is never the
 * model's guess.
 */

export interface TabNote {
  /** 0 = lowest string. */
  string: number;
  fret: number;
  midi: number;
  /** Picking-hand finger for fingerstyle: p (thumb), i, m, a. */
  finger?: 'p' | 'i' | 'm' | 'a';
}
export interface TabEvent {
  /** Start, in beats from the beginning. */
  at: number;
  /** Length in beats. */
  dur: number;
  notes: TabNote[];
  /** The chord in force, when there is one. */
  chord?: string;
  bar: number;
}
export interface Tab {
  /** Set when the app moved notes by octaves to fit the instrument. */
  moved?: string;
  meter: [number, number];
  bars: number;
  events: TabEvent[];
  /** Highest fret used: how far up the neck the piece goes. */
  maxFret: number;
  /** Chapters of a whole song or piece (bars from..to, 0-based, inclusive), in playing order. */
  sections?: TabSection[];
}

export interface TabSection {
  name: string;
  from: number;
  to: number;
  /** How many times the section is played in the song (the card writes it out once). */
  repeats?: number;
}

/** Whether a message holds ASCII tab: four or more string lines such as e|--0--3--|. */
export function looksLikeTab(text: string): boolean {
  return (text.match(/^\s*[A-Ga-g][#b]?\s*[|:][-0-9|xhpbr/\\~ ]{6,}/gm) ?? []).length >= 4;
}

/**
 * A whole song as fingerstyle: each section arranged on its own (so a chapter
 * starts cleanly on its first bar), then joined, with the held ending only on
 * the last one. Short sections are not padded, so the chapters match the song.
 */
export function fingerstyleSong(parts: Array<{ name: string; chords: Array<{ chord: string; beats?: number }>; repeats?: number }>, patternId: string, tuning: Tuning, meter: [number, number] = [4, 4], position: 'open' | 'neck' = 'open', opts: { simplify?: boolean } = {}) {
  const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
  const one = parts.length === 1;
  const events: TabEvent[] = [];
  const sections: TabSection[] = [];
  const shapes: ReturnType<typeof fingerstyle>['shapes'] = [];
  const changes = new Set<string>();
  let bar = 0;
  let maxFret = 0;
  parts.forEach((p, i) => {
    const t = fingerstyle(p.chords, patternId, tuning, meter, position, { simplify: opts.simplify, minBars: one ? 4 : 0, cadence: i === parts.length - 1 });
    for (const e of t.events) events.push({ ...e, at: e.at + bar * beatsPerBar, bar: e.bar + bar });
    sections.push({ name: p.name, from: bar, to: bar + t.bars - 1, ...(p.repeats && p.repeats > 1 ? { repeats: p.repeats } : {}) });
    for (const sh of t.shapes) if (!shapes.some((x) => x.chord === sh.chord && x.frets === sh.frets)) shapes.push(sh);
    for (const c of t.changes) changes.add(c);
    maxFret = Math.max(maxFret, t.maxFret);
    bar += t.bars;
  });
  return { meter, bars: bar, events, maxFret, ...(one ? {} : { sections }), shapes, changes: [...changes] };
}

/** "E4", "F#3", "Bb5" -> MIDI (C4 = 60). */
export function pitchToMidi(p: string): number | null {
  const m = /^([A-Ga-g](?:##|bb|#|b|♯|♭)?)(-?\d)$/.exec(p.trim());
  if (!m) return null;
  const n = parseNote(m[1]);
  if (!n) return null;
  // The octave number belongs to the letter: B#3 is C4 and Cb4 is B3.
  const letterPc = pc({ letter: n.letter, acc: 0 });
  return 12 * (Number(m[2]) + 1) + letterPc + n.acc;
}

interface Pos {
  string: number;
  fret: number;
}

function positions(midi: number, tuning: Tuning, minString: number, maxFret: number): Pos[] {
  const out: Pos[] = [];
  tuning.strings.forEach((open, s) => {
    const f = midi - open;
    if (s >= minString && f >= 0 && f <= maxFret) out.push({ string: s, fret: f });
  });
  return out;
}

/**
 * Places a line of notes on the neck. The search state is the note's string and
 * fret plus where the hand sits (the index finger's fret; the hand covers four
 * frets from there). Notes inside the hand are free, open strings are free, and
 * moving the hand costs, so the result stays in positions like a player's would.
 * minString(i) keeps note i above a bass string that is busy at the same time.
 */
export function placeLine(midis: number[], tuning: Tuning, opts: { maxFret?: number; minString?: (i: number) => number; preferFret?: number } = {}): (Pos | null)[] {
  const maxFret = opts.maxFret ?? 15;
  type State = { pos: Pos; hand: number; cost: number; back: number };
  const layers: State[][] = midis.map((m, i) => {
    const out: State[] = [];
    for (const pos of positions(m, tuning, opts.minString?.(i) ?? 0, maxFret)) {
      const hands = pos.fret === 0 ? [0] : [pos.fret - 3, pos.fret - 2, pos.fret - 1, pos.fret].filter((h) => h >= 1);
      for (const hand of hands) out.push({ pos, hand, cost: Infinity, back: -1 });
    }
    return out;
  });
  const handCost = (from: number, to: number) => (to === 0 || from === to ? 0 : from === 0 ? Math.abs(to - (opts.preferFret ?? 1)) * 0.3 + 0.5 : 2 + Math.abs(to - from) * 0.3);
  // An open string keeps the hand where it was: carry the previous hand through it.
  let prev: State[] | null = null;
  for (const layer of layers) {
    for (const st of layer) {
      const own = st.pos.fret * 0.02;
      if (!prev || !prev.length) {
        st.cost = own + (st.hand ? Math.abs(st.hand - (opts.preferFret ?? 1)) * 0.3 : 0);
        continue;
      }
      prev.forEach((q, k) => {
        const qHand = q.hand;
        const hand = st.hand === 0 ? qHand : st.hand;
        const c = q.cost + own + handCost(qHand, hand) + (Math.abs(st.pos.string - q.pos.string) > 2 ? 0.3 : 0);
        if (c < st.cost) {
          st.cost = c;
          st.back = k;
        }
      });
      if (st.hand === 0 && st.back >= 0) st.hand = prev[st.back].hand;
    }
    if (layer.length) prev = layer;
  }
  const out: (Pos | null)[] = new Array(midis.length).fill(null);
  // Walk back through each run of placeable notes.
  let i = layers.length - 1;
  while (i >= 0) {
    if (!layers[i].length) {
      i--;
      continue;
    }
    let k = layers[i].reduce((b, st, idx, arr) => (st.cost < arr[b].cost ? idx : b), 0);
    while (i >= 0 && layers[i].length) {
      out[i] = layers[i][k].pos;
      const b = layers[i][k].back;
      i--;
      if (b < 0) break;
      while (i >= 0 && !layers[i].length) i--;
      k = b;
    }
  }
  return out;
}

export interface MelodyNote {
  /** "E4", or "rest". */
  pitch: string;
  /** Beats. */
  beats: number;
}

/**
 * A melody written compactly: "Bb4:1 G5:3 F5:.5 r:1 Eb5". Each token is a
 * pitch (or r for a rest) and its length in beats after a colon (default 1).
 */
export function readNotes(text: string): MelodyNote[] | { error: string } {
  const out: MelodyNote[] = [];
  const bad: string[] = [];
  for (const tok of text.trim().split(/[\s,|]+/).filter(Boolean)) {
    const m = /^([A-Ga-g](?:##|bb|#|b|♯|♭)?-?\d|r|rest)(?::(\d*\.?\d+)(?:\/(\d+))?)?$/i.exec(tok);
    if (!m) {
      bad.push(tok);
      continue;
    }
    const beats = m[2] ? Number(m[2]) / (m[3] ? Number(m[3]) : 1) : 1;
    if (!(beats > 0 && beats <= 16)) {
      bad.push(tok);
      continue;
    }
    out.push({ pitch: /^r/i.test(m[1]) ? 'rest' : m[1], beats });
  }
  if (bad.length) return { error: `Unreadable notes: ${bad.slice(0, 6).join(' ')}. Write each as pitch:beats, e.g. "Bb4:1 G5:3 F5:0.5 r:1".` };
  return out;
}

/** Fingerstyle patterns, one token per step: p bass, P alternate bass, i/m/a treble strings, + joins a pinch, - rest. */
export const FINGER_PATTERNS: Record<string, { name: string; meters: string[]; perBeat: number; steps: string[]; level: string; how: string }> = {
  'pima-arpeggio': { name: 'Arpeggio (p-i-m-a)', meters: ['4/4'], perBeat: 2, steps: ['p', 'i', 'm', 'a', 'm', 'i', 'm', 'i'], level: 'beginner', how: 'Thumb plays the bass, then index, middle, ring climb the top three strings and come back down. Keep the fingers close to their strings.' },
  'waltz-arpeggio': { name: 'Waltz arpeggio (3/4)', meters: ['3/4'], perBeat: 2, steps: ['p', 'i', 'm', 'a', 'm', 'i'], level: 'beginner', how: 'One bass note on beat 1, then the fingers rise and fall: a gentle 1-2-3 sway for ballads and film themes.' },
  'ballad-eighths': { name: 'Ballad eighths', meters: ['4/4'], perBeat: 2, steps: ['p', 'i', 'm', 'i', 'a', 'i', 'm', 'i'], level: 'beginner', how: 'Bass on 1, then index returns between every other finger, so the pattern rolls evenly. Good for slow love songs.' },
  travis: { name: 'Travis picking', meters: ['4/4'], perBeat: 2, steps: ['p+a', 'm', 'P', 'i', 'p', 'm', 'P', 'i'], level: 'intermediate', how: 'The thumb alternates between two bass strings on every beat, steady as a clock, while the fingers fill the off-beats. Practise the thumb alone first.' },
  'flowing-sixteenths': { name: 'Flowing sixteenths', meters: ['4/4'], perBeat: 4, steps: ['p', 'i', 'm', 'a', 'm', 'i', 'm', 'i', 'P', 'i', 'm', 'a', 'm', 'i', 'm', 'i'], level: 'intermediate', how: 'A continuous ripple like a piano left hand. Let every note ring, keep the dynamics even, and lean slightly on each bass note.' },
  'nocturne-broad': { name: 'Broad arpeggio (nocturne)', meters: ['12/8', '4/4'], perBeat: 3, steps: ['p', 'i', 'm', 'a', 'm', 'i', 'P', 'i', 'm', 'a', 'm', 'i'], level: 'advanced', how: 'Wide rolling arpeggios under a singing melody, as in a piano nocturne: bass on each main beat, the fingers sweep up and down. Keep the accompaniment soft so the melody sings over it.' },
  bossa: { name: 'Bossa nova', meters: ['4/4'], perBeat: 2, steps: ['p', '-', 'i+m+a', 'P', '-', 'i+m+a', 'p', 'i+m+a'], level: 'advanced', how: 'Thumb on beats 1 and 3 like a steady bass drum; the fingers pluck the chord together on the syncopations. Light and dry.' },
  'jazz-comp': { name: 'Jazz comp (Charleston)', meters: ['4/4'], perBeat: 2, steps: ['p+i+m+a', '-', '-', 'i+m+a', 'P', '-', '-', '-'], level: 'advanced', how: 'Swing the eighths. Bass and chord together on 1, the chord again on the and of 2, then the thumb alone on 3. Keep it short and light: lift the fretting hand just off the strings to stop each chord.' },
  'jazz-walk': { name: 'Walking bass with stabs', meters: ['4/4'], perBeat: 2, steps: ['p+i+m+a', '-', 'P', 'i+m+a', 'p', '-', 'P', '-'], level: 'expert', how: 'The thumb walks a bass note on every beat while the fingers stab the chord on 1 and the and of 2, like a bassist and a pianist at once. Swing the eighths and keep the bass legato.' },
  block: { name: 'Block chords', meters: ['4/4', '3/4'], perBeat: 1, steps: ['p+i+m+a', 'i+m+a', 'i+m+a', 'i+m+a'], level: 'beginner', how: 'Pluck the bass and three fingers together on each beat: the simplest fingerstyle, and a good first step.' },
};

function chordStrings(sym: string, tuning: Tuning, voicing?: Voicing | null) {
  const c = parseChordSymbol(sym);
  if (!c) return null;
  const v = voicing ?? commonVoicing(c, tuning);
  if (!v) return null;
  const sounded = v.frets.map((f, s) => (f === null ? null : { string: s, fret: f, midi: tuning.strings[s] + f })).filter((x): x is { string: number; fret: number; midi: number } => !!x);
  if (sounded.length < 3) return null;
  // Bass: the root on the lowest string that plays it, else the lowest note.
  const rootPc = pc(c.root);
  const bass = sounded.find((x) => mod12(x.midi) === (c.bass ? pc(c.bass) : rootPc)) ?? sounded[0];
  const above = sounded.filter((x) => x.string > bass.string);
  // The thumb alternates to the fifth (or the root an octave up) on a nearby string, as fingerpickers do.
  const near = above.filter((x) => x.string - bass.string <= 2);
  const fifth = mod12(pc(c.root) + 7);
  const alt = near.find((x) => mod12(x.midi) === fifth) ?? near.find((x) => mod12(x.midi) === mod12(bass.midi)) ?? near[0] ?? bass;
  // The fingers take three upper notes that keep the chord's colour: the 3rd and 7th
  // (or 6th, 9th) before doubled roots, then the higher strings, which carry the tune.
  const colour = new Map(c.quality.formula.map((t) => [mod12(pc(c.root) + parseInterval(t).semitones), t]));
  const weight = (x: { midi: number }) => {
    const t = colour.get(mod12(x.midi));
    return t === undefined ? 0 : /^b?3$/.test(t) ? 3 : /7$/.test(t) ? 3 : t === '1' ? 0.5 : t === '5' ? 1 : 2;
  };
  let top = above.slice(-3);
  if (above.length > 3) {
    let best = -Infinity;
    for (let x = 0; x < above.length; x++)
      for (let y = x + 1; y < above.length; y++)
        for (let z = y + 1; z < above.length; z++) {
          const pick = [above[x], above[y], above[z]];
          const pcs = new Set(pick.map((q) => mod12(q.midi)));
          const score = [...pcs].reduce((n, p) => n + weight({ midi: p }), 0) * 10 + pick.reduce((n, q) => n + q.string, 0);
          if (score > best) {
            best = score;
            top = pick;
          }
        }
  }
  while (top.length < 3) top.unshift(top[0] ?? bass);
  return { bass, alt, i: top[0], m: top[1], a: top[2] };
}

/**
 * The shape for each chord. Open position uses the standard shapes; up the
 * neck picks four-to-five-string voicings that each sit close to the last, so
 * the hand moves little and the inner voices lead smoothly.
 */
export function chooseShapes(chords: string[], tuning: Tuning, position: 'open' | 'neck'): Array<Voicing | null> {
  let prev: Voicing | null = null;
  return chords.map((sym) => {
    const c = parseChordSymbol(sym);
    if (!c) return null;
    if (position === 'open') return commonVoicing(c, tuning) ?? findVoicings(c, tuning, { limit: 1 })[0] ?? null;
    const vs = findVoicings(c, tuning, { window: [2, 10], minStrings: 4, limit: 16 });
    if (!vs.length) return commonVoicing(c, tuning) ?? null;
    const cost = (v: Voicing) => {
      if (!prev) return Math.abs(v.baseFret - 5) - v.score * 0.01;
      const a = prev.notes.map((n) => n.midi).sort((x, y) => x - y);
      const b = v.notes.map((n) => n.midi).sort((x, y) => x - y);
      // Each note of the new chord to the nearest note of the last: smooth voice leading.
      const lead = b.reduce((sum, m) => sum + Math.min(...a.map((x) => Math.abs(x - m))), 0);
      return lead + Math.abs(v.baseFret - prev.baseFret) * 1.5 - v.score * 0.01;
    };
    const pick = [...vs].sort((x, y) => cost(x) - cost(y))[0];
    prev = pick;
    return pick;
  });
}

/**
 * Makes the chord list into a phrase a learner can play: for beginners, a chord
 * lasting under two beats (a passing chord) is folded into the one before it;
 * a progression shorter than minBars is repeated to fill them.
 */
export function phraseChords(chords: Array<{ chord: string; beats?: number }>, beatsPerBar: number, opts: { simplify?: boolean; minBars?: number } = {}): { chords: Array<{ chord: string; beats: number }>; changes: string[] } {
  const changes: string[] = [];
  let out = chords.map((c) => ({ chord: c.chord, beats: c.beats ?? beatsPerBar }));
  if (opts.simplify && out.some((c) => c.beats < 2)) {
    const merged: typeof out = [];
    for (const c of out) {
      const last = merged.at(-1);
      if (c.beats < 2 && last) last.beats += c.beats;
      else if (last && last.beats < 2) {
        last.beats += c.beats;
        last.chord = c.chord;
      } else merged.push({ ...c });
    }
    out = merged;
    changes.push('Quick passing chords are left out so each chord lasts at least two beats.');
  }
  const total = out.reduce((n, c) => n + c.beats, 0);
  const min = (opts.minBars ?? 0) * beatsPerBar;
  if (total > 0 && total < min) {
    const reps = Math.ceil(min / total);
    out = Array.from({ length: reps }, () => out.map((c) => ({ ...c }))).flat();
    changes.push(`The progression is played ${reps} times to make a ${Math.round((total * reps) / beatsPerBar)}-bar phrase.`);
  }
  return { chords: out, changes };
}

export function fingerstyle(chordsIn: Array<{ chord: string; beats?: number }>, patternId: string, tuning: Tuning, meter: [number, number] = [4, 4], position: 'open' | 'neck' = 'open', opts: { simplify?: boolean; minBars?: number; cadence?: boolean } = {}): Tab & { shapes: Array<{ chord: string; frets: string; position: string }>; changes: string[] } {
  const pat = FINGER_PATTERNS[patternId] ?? FINGER_PATTERNS['pima-arpeggio'];
  const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
  const { chords, changes } = phraseChords(chordsIn, beatsPerBar, opts);
  const shapes = chooseShapes(chords.map((c) => c.chord), tuning, position);
  const stepBeats = 1 / pat.perBeat;
  const events: TabEvent[] = [];
  let at = 0;
  let maxFret = 0;
  for (const [ci, { chord, beats }] of chords.entries()) {
    const cs = chordStrings(chord, tuning, shapes[ci]);
    const len = beats ?? beatsPerBar;
    const steps = Math.round(len / stepBeats);
    for (let k = 0; k < steps; k++) {
      const tok = pat.steps[k % pat.steps.length];
      if (tok === '-' || !cs) continue;
      const notes: TabNote[] = tok.split('+').map((t) => {
        const x = t === 'p' ? cs.bass : t === 'P' ? cs.alt : t === 'i' ? cs.i : t === 'm' ? cs.m : cs.a;
        maxFret = Math.max(maxFret, x.fret);
        return { string: x.string, fret: x.fret, midi: x.midi, finger: t === 'P' ? 'p' : (t as TabNote['finger']) };
      });
      // A pinch on one string is one note.
      const uniq = notes.filter((n, idx) => notes.findIndex((o) => o.string === n.string) === idx);
      events.push({ at: at + k * stepBeats, dur: stepBeats, notes: uniq, chord, bar: Math.floor((at + k * stepBeats) / beatsPerBar) });
    }
    at += len;
  }
  // End like a player would: the last chord as one held pinch, bass and fingers together.
  if (opts.cadence && chords.length) {
    const lastLen = chords.at(-1)!.beats;
    const start = Math.max(at - lastLen, (Math.ceil(at / beatsPerBar) - 1) * beatsPerBar);
    const cs = chordStrings(chords.at(-1)!.chord, tuning, shapes.at(-1));
    if (cs && at - start >= 1) {
      for (let i = events.length - 1; i >= 0 && events[i].at >= start - 1e-9; i--) events.pop();
      const pinch = [{ ...cs.bass, finger: 'p' as const }, { ...cs.i, finger: 'i' as const }, { ...cs.m, finger: 'm' as const }, { ...cs.a, finger: 'a' as const }];
      events.push({ at: start, dur: at - start, notes: pinch.filter((n, idx) => pinch.findIndex((o) => o.string === n.string) === idx), chord: chords.at(-1)!.chord, bar: Math.floor(start / beatsPerBar) });
    }
  }
  // Each note lasts until the next one in its bar, so the rhythm reads (and rings) as played.
  for (const [k, e] of events.entries()) {
    const barEnd = (e.bar + 1) * beatsPerBar;
    const next = events[k + 1]?.at ?? barEnd;
    e.dur = Math.max(e.dur, Math.min(next, barEnd) - e.at);
  }
  const seen = new Set<string>();
  const shapeList = chords.flatMap((c, i) => {
    const v = shapes[i];
    const key = `${c.chord}:${v?.id}`;
    if (!v || seen.has(key)) return [];
    seen.add(key);
    const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
    return [{ chord: parseChordSymbol(c.chord)?.symbol ?? c.chord, frets: v.frets.map((f) => (f === null ? 'x' : f)).join('-'), position: fretted.length && Math.min(...fretted) > 2 ? `fret ${Math.min(...fretted)}` : 'open position' }];
  });
  return { meter, bars: Math.ceil(at / beatsPerBar - 1e-9), events, maxFret, shapes: shapeList, changes };
}

/**
 * Makes a pasted tab teachable: the picking finger for each note (thumb on the
 * three bass strings, i-m-a on the rest, as classical players assign them) and
 * the chord each bar spells, so the card can name chords and show the shapes.
 */
export function teachable(tab: Tab, strings: number): Tab {
  const chords = barChords(tab);
  const fingers = ['i', 'm', 'a'] as const;
  const events = tab.events.map((e) => ({
    ...e,
    chord: e.chord ?? (chords[e.bar] || undefined),
    notes: e.notes.map((n) => ({ ...n, finger: n.finger ?? (n.string < strings - 3 ? ('p' as const) : fingers[Math.min(2, n.string - (strings - 3))]) })),
  }));
  return { ...tab, events };
}

const PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const PC_SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/**
 * What a teacher would say about each bar, as facts: which notes the thumb and
 * fingers play on which strings, sections of two bars, and the hardest bar and
 * why. The model teaches from these instead of reading frets off the tab.
 */
/**
 * What the coach may say about a tab, bar by bar. On guitar (picking) the notes are grouped by the
 * thumb and the fingers; on any other instrument they are listed in the order they are played.
 */
export function lessonFacts(tab: Tab, names: string[], opts: { picking?: boolean; spelling?: 'sharps' | 'flats' } = {}) {
  const picking = opts.picking ?? true;
  const PC = opts.spelling === 'sharps' ? PC_SHARPS : PC_NAMES;
  const where = (n: TabNote) => `${PC[mod12(n.midi)]} (${names[n.string]} string, ${n.fret === 0 ? 'open' : `fret ${n.fret}`})`;
  const perBar = Array.from({ length: tab.bars }, (_, b) => {
    const evs = tab.events.filter((e) => e.bar === b);
    const all = evs.flatMap((e) => e.notes);
    const thumb = [...new Set(all.filter((n) => n.finger === 'p').map(where))];
    const fingers = [...new Set(all.filter((n) => n.finger && n.finger !== 'p').map((n) => `${n.finger} ${where(n)}`))];
    const top = evs.map((e) => e.notes.reduce((a, n) => (n.midi > a.midi ? n : a), e.notes[0])).filter(Boolean);
    const fretted = all.filter((n) => n.fret > 0).map((n) => n.fret);
    // A stretch is the spread the hand holds at once: notes played together, or one straight after another.
    // Across a whole bar the hand may simply move, which is a shift, not a stretch.
    let span = 0;
    let lo = 0;
    let hi = 0;
    evs.forEach((e, i) => {
      const f = [...e.notes, ...(evs[i + 1]?.notes ?? [])].filter((n) => n.fret > 0).map((n) => n.fret);
      if (f.length > 1 && Math.max(...f) - Math.min(...f) > span) {
        span = Math.max(...f) - Math.min(...f);
        lo = Math.min(...f);
        hi = Math.max(...f);
      }
    });
    const perBeat = evs.length / Math.max(1, tab.meter[0] === 12 ? 4 : tab.meter[0] === 6 ? 2 : tab.meter[0]);
    const high = fretted.length ? Math.max(...fretted) : 0;
    const chord = evs.find((e) => e.chord)?.chord;
    const inBar = new Set(evs.map((e) => e.chord).filter(Boolean)).size;
    const prev = tab.events.filter((e) => e.bar === b - 1 && e.chord).at(-1)?.chord;
    const changes = !!chord && !!prev && prev !== chord;
    const score = span * 2 + perBeat * 1.5 + (high > 5 ? 2 : 0) + (inBar > 1 ? 2 : 0) + (changes ? 1 : 0);
    const name = (c?: string) => (c ? parseChordSymbol(c)?.symbol ?? c : '');
    const why =
      span >= 3 && span <= 6 ? `a stretch from fret ${lo} to fret ${hi}`
      : span > 6 ? `a quick shift between fret ${lo} and fret ${hi}`
      : inBar > 1 ? 'two chords inside one bar'
      : perBeat > 2 ? 'the busiest picking'
      : high > 5 ? `the hand moves up to fret ${high}`
      : changes ? `the change from ${name(prev)} to ${name(chord)} on its first beat`
      : 'keeping the picking even';
    const head = `bar ${b + 1}${chord ? ` (${parseChordSymbol(chord)?.symbol ?? chord})` : ''}`;
    const inOrder = evs.flatMap((e) => [...e.notes].sort((x, y) => x.midi - y.midi).map(where));
    return {
      fact: picking
        ? `${head}: thumb ${thumb.join(', ') || 'rests'}; fingers ${fingers.join(', ') || 'rest'}; tune (top notes) ${[...new Set(top.map((n) => PC[mod12(n.midi)]))].join(' ')}`
        : `${head}: notes in order ${inOrder.slice(0, 16).join(', ') || 'rest'}${inOrder.length > 16 ? ', …' : ''}`,
      score,
      why,
    };
  });
  const chordsIn = (from: number, to: number) => [...new Set(tab.events.filter((e) => e.bar >= from && e.bar <= to && e.chord).map((e) => parseChordSymbol(e.chord!)?.symbol ?? e.chord!))];
  const hardestIn = (from: number, to: number) => {
    let h = from;
    for (let b = from; b <= to; b++) if (perBar[b].score > perBar[h].score) h = b;
    return h;
  };
  // A whole song: facts per chapter, with the opening bars of each, so a long song stays short to read.
  if (tab.sections?.length) {
    const chapters = tab.sections.map((c) => {
      const h = hardestIn(c.from, c.to);
      return {
        chapter: `${c.name} (bars ${c.from + 1}–${c.to + 1}${c.repeats ? `, played ${c.repeats} times` : ''}): ${chordsIn(c.from, c.to).join(', ')}`,
        opening: perBar.slice(c.from, Math.min(c.to, c.from + 1) + 1).map((x) => x.fact),
        hardestBar: `bar ${h + 1}: ${perBar[h].why}`,
      };
    });
    const h = hardestIn(0, tab.bars - 1);
    return { bars: tab.bars, chapters, hardestBar: `bar ${h + 1} (${tab.sections.find((c) => h >= c.from && h <= c.to)?.name}): ${perBar[h].why}` };
  }
  const size = tab.bars > 8 ? 4 : 2;
  const sections = Array.from({ length: Math.ceil(tab.bars / size) }, (_, k) => {
    const from = k * size + 1;
    const to = Math.min(tab.bars, from + size - 1);
    const chords = [...new Set(tab.events.filter((e) => e.bar >= from - 1 && e.bar <= to - 1 && e.chord).map((e) => e.chord!))];
    return `bars ${from}–${to}${chords.length ? `: ${chords.join(', ')}` : ''}`;
  });
  const hard = perBar.reduce((a, x, i) => (x.score > perBar[a].score ? i : a), 0);
  return { bars: tab.bars, sections, perBar: perBar.map((x) => x.fact), hardestBar: perBar.length ? `bar ${hard + 1}: ${perBar[hard].why}` : null };
}

/**
 * The chord each bar of a tab spells, for describing a tab truthfully. Notes
 * count by how long they ring, and the bass counts double, so a quick melody
 * note passing through does not turn a plain Am into Am9 or Fmaj7 into Fmaj13.
 */
export function barChords(tab: Tab): string[] {
  return Array.from({ length: tab.bars }, (_, b) => {
    const evs = tab.events.filter((e) => e.bar === b);
    const notes = evs.flatMap((e) => e.notes);
    if (notes.length < 2) return '';
    // The bass is the lowest note of the bar's first sound, else the lowest note in the bar.
    const first = evs[0]?.notes ?? [];
    const lowest = Math.min(...notes.map((n) => n.midi));
    const bassMidi = first.length && Math.min(...first.map((n) => n.midi)) <= lowest + 7 ? Math.min(...first.map((n) => n.midi)) : lowest;
    const weights = new Array(12).fill(0);
    for (const e of evs) {
      const low = Math.min(...e.notes.map((n) => n.midi));
      for (const n of e.notes) weights[mod12(n.midi)] += Math.max(0.25, Math.min(e.dur, 4)) * (n.midi === low && n.midi < bassMidi + 12 ? 2 : 1);
    }
    weights[mod12(bassMidi)] += 1;
    const total = weights.reduce((s, w) => s + w, 0);
    // Keep the notes that carry the harmony: the bass, and anything that rings for a real share of the bar.
    const strong = weights.map((w, pc) => (pc === mod12(bassMidi) || w >= total * 0.12 ? pc : -1)).filter((pc) => pc >= 0);
    const all = [...new Set(notes.map((n) => mod12(n.midi)))];
    // A third decides major or minor, so it stays even when it is brief: fingerstyle is not power chords.
    const thirds = all.filter((pc) => [3, 4].includes(mod12(pc - mod12(bassMidi))) || strong.some((r) => [3, 4].includes(mod12(pc - r)) && weights[r] >= total * 0.2));
    const pcs = strong.length >= 2 ? [...new Set([...strong, ...thirds])] : all;
    const name = (set: number[]) => identifyChord(set, { bassPc: mod12(bassMidi), pref: 'sharps', weights }).filter((m) => !m.missing.length && m.score >= 0.5 && (all.length <= 2 || m.chord.quality.id !== '5'));
    const found = name(pcs).length ? name(pcs) : name(all);
    if (!found.length) return '';
    // Among names that explain the bar about as well, the plainest wins.
    const best = found[0].score;
    const plain = found.filter((m) => m.score >= best - 0.08).sort((x, y) => x.chord.tones.length - y.chord.tones.length || y.score - x.score)[0];
    return plain.chord.symbol;
  });
}

/**
 * A melody as tab; with chords, a chord-melody arrangement: the bass of each
 * chord on its first beat, the melody on the strings above it.
 */
const pitchName = (m: number) => `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;

export function melodyTab(melody: MelodyNote[], tuning: Tuning, opts: { meter?: [number, number]; chords?: Array<{ chord: string; beats?: number }>; maxFret?: number } = {}): Tab | { error: string } {
  const meter = opts.meter ?? [4, 4];
  const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
  const notes = melody.map((n) => ({ ...n, midi: /^rest$/i.test(n.pitch) ? null : pitchToMidi(n.pitch) }));
  const bad = notes.filter((n) => n.midi === null && !/^rest$/i.test(n.pitch)).map((n) => n.pitch);
  if (bad.length) return { error: `Unreadable pitches: ${[...new Set(bad)].join(', ')}. Write scientific pitch like E4, F#3, Bb5 (C4 is middle C; guitar sounds an octave below written music, so the low E string is E2).` };
  // A melody sits best between the third string and the top of the neck; leave room below it for the bass.
  // Re-entrant tunings (ukulele GCEA) have their lowest note on an inner string.
  const lowest = Math.min(...tuning.strings) + (opts.chords?.length ? 7 : 0);
  const highest = Math.max(...tuning.strings) + (opts.maxFret ?? 15);
  const sounding0 = notes.filter((n) => n.midi !== null).map((n) => n.midi!);
  // Written music is an octave above how guitar sounds, and models often mix octaves: move the whole line
  // by octaves to fit most notes, then fold any stragglers in by an octave.
  let shift = 0;
  let bestFit = -1;
  for (const k of [0, -12, 12, -24, 24]) {
    const fit = sounding0.filter((m) => m + k >= lowest && m + k <= highest).length;
    if (fit > bestFit) {
      bestFit = fit;
      shift = k;
    }
  }
  let folded = 0;
  for (const n of notes) {
    if (n.midi === null) continue;
    let m = n.midi + shift;
    while (m < lowest) m += 12;
    while (m > highest) m -= 12;
    if (m !== n.midi + shift) folded++;
    n.midi = m;
  }
  if (sounding0.length && folded > sounding0.length / 3) return { error: `Too many notes are out of this instrument's range in different octaves. Write the melody in one octave, between ${pitchName(lowest)} and ${pitchName(highest)}.` };

  // Bass notes from the chords, placed on the low strings.
  const bassAt: Array<{ at: number; end: number; note: TabNote; chord: string }> = [];
  if (opts.chords?.length) {
    let at = 0;
    for (const { chord, beats } of opts.chords) {
      const c = parseChordSymbol(chord);
      const len = beats ?? beatsPerBar;
      if (c) {
        const bpc = c.bass ? pc(c.bass) : pc(c.root);
        // Lowest playable bass at or above the low E: string 0 or 1 within the first 7 frets.
        const choices = [0, 1, 2].flatMap((s) => { const f = mod12(bpc - tuning.strings[s]); return f <= 7 ? [{ string: s, fret: f, midi: tuning.strings[s] + f }] : []; });
        const b = choices.sort((x, y) => x.string - y.string)[0];
        if (b) bassAt.push({ at, end: at + len, note: { ...b, finger: 'p' }, chord: c.symbol });
      }
      at += len;
    }
  }
  let t = 0;
  const timed = notes.map((n) => { const e = { ...n, at: t }; t += n.beats; return e; });
  const sounding = timed.filter((n) => n.midi !== null);
  const bassUnder = (at: number) => bassAt.find((b) => at >= b.at && at < b.end);
  const placed = placeLine(sounding.map((n) => n.midi!), tuning, { maxFret: opts.maxFret, minString: (i) => { const b = bassUnder(sounding[i].at); return b ? b.note.string + 1 : 0; }, preferFret: 2 });
  const missing = sounding.filter((_, i) => !placed[i]).map((n) => n.pitch);
  if (missing.length) return { error: `Could not fit ${[...new Set(missing)].join(', ')} above the bass: lower the bass or raise the melody an octave.` };
  const events: TabEvent[] = [];
  sounding.forEach((n, i) => {
    const p = placed[i]!;
    events.push({ at: n.at, dur: n.beats, notes: [{ string: p.string, fret: p.fret, midi: n.midi! }], chord: bassUnder(n.at)?.chord, bar: Math.floor(n.at / beatsPerBar) });
  });
  for (const b of bassAt) {
    const same = events.find((e) => Math.abs(e.at - b.at) < 1e-6);
    if (same) same.notes.unshift(b.note);
    else events.push({ at: b.at, dur: Math.min(1, b.end - b.at), notes: [b.note], chord: b.chord, bar: Math.floor(b.at / beatsPerBar) });
  }
  events.sort((a, b) => a.at - b.at);
  const total = Math.max(t, bassAt.at(-1)?.end ?? 0);
  return { meter, bars: Math.ceil(total / beatsPerBar - 1e-9), events, maxFret: Math.max(0, ...events.flatMap((e) => e.notes.map((x) => x.fret))), ...(shift || folded ? { moved: `${shift ? `Moved ${shift > 0 ? 'up' : 'down'} ${Math.abs(shift) / 12} octave${Math.abs(shift) > 12 ? 's' : ''} to fit your instrument.` : ''}${folded ? ` ${folded} note${folded > 1 ? 's' : ''} moved by an octave to stay in range.` : ''}`.trim() } : {}) };
}

/** Plain-text tab (high string on top), for printing and for the screen reader. */
export function tabText(tab: Tab, tuning: Tuning, names: string[]): string {
  const rows = tuning.strings.map(() => [] as string[]);
  let lastBar = 0;
  for (const e of tab.events) {
    if (e.bar !== lastBar) {
      rows.forEach((r) => r.push('|'));
      lastBar = e.bar;
    }
    const w = Math.max(...e.notes.map((n) => String(n.fret).length));
    rows.forEach((r, s) => {
      const n = e.notes.find((x) => x.string === s);
      r.push((n ? String(n.fret) : '').padEnd(w, '-') + '-');
    });
  }
  return rows.map((r, s) => `${names[s].padEnd(2)}|-${r.join('')}|`).reverse().join('\n');
}

/**
 * Reads ASCII tab the user pasted (their own copy): blocks of string lines
 * like "e|--0--3--|". Timing comes from column spacing inside each bar, so it
 * is approximate; the order of notes and the frets are exact.
 */
export function readAsciiTab(text: string, tuning: Tuning, beatsPerBar = 4): Tab | { error: string } {
  const n = tuning.strings.length;
  // Site markup ([tab], [ch]G[/ch]) is not part of the tab.
  const lines = text.replace(/\r/g, '').replace(/\[\/?tab\]/g, '').replace(/\[ch\]([^[]*)\[\/ch\]/g, '$1').split('\n');
  const isRow = (l: string) => /^\s*[A-Ga-g][#b]?\s*[|:]?\s*[-|0-9xhpbr/\\~.()^]{4,}/.test(l) || /^\s*\|?[-0-9xhpbr/\\~|^]{6,}\s*$/.test(l);
  // A rhythm line above a system: W H Q E S T (whole to thirty-second), a dot for dotted.
  const isRhythm = (l: string) => /^\s*([WHQESTwhqest]\.?\s+){1,}[WHQESTwhqest]\.?\s*$/.test(l) && (l.match(/[WHQEST]/gi) ?? []).length >= 2;
  const LABEL = /^\s*[[(]?\s*((?:intro|verse|pre-?chorus|chorus|bridge|outro|solo|interlude|instrumental|coda|ending|theme|part|section|riff)\b[^\])]{0,24})[\])]?\s*:?\s*$/i;
  // Collect blocks of n consecutive string rows, with the rhythm line and section name above them.
  const blocks: Array<{ rows: string[]; rhythm?: string; label?: string }> = [];
  for (let i = 0; i + n <= lines.length; ) {
    const run = lines.slice(i, i + n);
    if (run.every(isRow)) {
      let k = i - 1;
      while (k >= 0 && !lines[k].trim()) k--;
      const rhythm = k >= 0 && isRhythm(lines[k]) ? lines[k] : undefined;
      if (rhythm) k--;
      let label: string | undefined;
      for (let j = k; j >= 0 && j >= k - 3; j--) {
        if (isRow(lines[j])) break;
        const m = LABEL.exec(lines[j]);
        if (m) {
          label = m[1].trim().replace(/\s+/g, ' ').replace(/^./, (c) => c.toUpperCase());
          break;
        }
      }
      blocks.push({ rows: run, rhythm, label });
      i += n;
    } else i++;
  }
  if (!blocks.length) return { error: `No tab found: paste ${n} lines, one per string, high string first (e|--0--3--|).` };
  const VALUE: Record<string, number> = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25, t: 0.125 };
  type Bar = { notes: Array<{ at: number; dur: number; notes: TabNote[] }>; length: number | null; block: number };
  const bars: Bar[] = [];
  let maxFret = 0;
  blocks.forEach((block, bi) => {
    // High string is written first; strip the name and leading bar.
    const prefix = block.rows[0].length - block.rows[0].replace(/^\s*[A-Ga-g][#b]?\s*[|:]?/, '').length;
    const rows = block.rows.map((l) => l.replace(/^\s*[A-Ga-g][#b]?\s*[|:]?/, '').replace(/\s+$/, ''));
    const width = Math.max(...rows.map((r) => r.length));
    const padded = rows.map((r) => r.padEnd(width, '-'));
    // Rhythm marks by column, lined up with the rows.
    const marks = new Map<number, number>();
    if (block.rhythm) {
      const r = block.rhythm.slice(prefix);
      for (const m of r.matchAll(/([WHQEST])(\.?)/gi)) marks.set(m.index!, VALUE[m[1].toLowerCase()] * (m[2] ? 1.5 : 1));
    }
    // Bars: columns where every row has a bar line.
    const cuts = [-1];
    for (let c = 0; c < width; c++) if (padded.every((r) => r[c] === '|')) cuts.push(c);
    if (cuts.at(-1) !== width - 1) cuts.push(width);
    for (let b = 0; b + 1 < cuts.length; b++) {
      const lo = cuts[b] + 1;
      const hi = cuts[b + 1];
      if (hi - lo < 2) continue;
      const cols = new Map<number, TabNote[]>();
      padded.forEach((r, row) => {
        const s = n - 1 - row;
        for (let c = lo; c < hi; c++) {
          if (!/\d/.test(r[c]) || (c > lo && /\d/.test(r[c - 1]))) continue;
          const m = /^\d{1,2}/.exec(r.slice(c, hi))!;
          const fret = Number(m[0]);
          if (fret > 24) continue;
          maxFret = Math.max(maxFret, fret);
          const list = cols.get(c) ?? [];
          list.push({ string: s, fret, midi: tuning.strings[s] + fret });
          cols.set(c, list);
        }
      });
      const keys = [...cols.keys()].sort((a, b2) => a - b2);
      if (!keys.length) continue;
      // With a rhythm line, every note takes the length written above it, and a mark with no note is a rest.
      const markAt = (c: number) => marks.get(c) ?? marks.get(c + 1) ?? marks.get(c - 1);
      const inBar = [...marks.keys()].filter((c) => c >= lo - 1 && c <= hi).sort((a, b2) => a - b2);
      if (inBar.length && keys.every((c) => markAt(c) !== undefined)) {
        let t = 0;
        const out: Bar['notes'] = [];
        for (const c of inBar) {
          const d = marks.get(c)!;
          const key = keys.find((k) => Math.abs(k - c) <= 1);
          if (key !== undefined && !out.some((o) => o.notes === cols.get(key))) out.push({ at: t, dur: d, notes: cols.get(key)!.sort((x, y) => x.string - y.string) });
          t += d;
        }
        bars.push({ notes: out, length: t, block: bi });
        continue;
      }
      const span = hi - lo;
      // Snap each column to the nearest eighth of the bar, or sixteenth when the bar is busier than eighths.
      const grid = keys.length > beatsPerBar * 2 ? 4 : 2;
      const snap = (c: number) => Math.round(((c - lo) / span) * beatsPerBar * grid) / grid;
      bars.push({
        notes: keys.map((c, k) => {
          const at = snap(c);
          const next = k + 1 < keys.length ? snap(keys[k + 1]) : beatsPerBar;
          return { at, dur: Math.max(1 / grid, next - at), notes: cols.get(c)!.sort((x, y) => x.string - y.string) };
        }),
        length: null,
        block: bi,
      });
    }
  });
  if (!bars.length) return { error: 'The tab lines have no fret numbers.' };
  // The time signature the rhythm lines add up to, when most bars agree.
  const lengths = bars.map((b) => b.length).filter((x): x is number => x !== null).map((x) => Math.round(x * 4) / 4);
  if (lengths.length >= bars.length / 2) {
    const count = new Map<number, number>();
    for (const l of lengths) count.set(l, (count.get(l) ?? 0) + 1);
    const [top] = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if ([2, 3, 4, 6].includes(top)) beatsPerBar = top;
  }
  const events: TabEvent[] = [];
  bars.forEach((b, i) => {
    // A pickup or an over-full bar keeps its own notes inside the bar.
    const scale = b.length && b.length > beatsPerBar + 1e-6 ? beatsPerBar / b.length : 1;
    for (const e of b.notes) events.push({ at: i * beatsPerBar + e.at * scale, dur: e.dur * scale, notes: e.notes, bar: i });
  });
  // Two columns that land on one beat position play together.
  const merged: TabEvent[] = [];
  for (const e of events) {
    const last = merged.at(-1);
    if (last && Math.abs(last.at - e.at) < 1e-6) last.notes.push(...e.notes.filter((x) => !last.notes.some((y) => y.string === x.string)));
    else merged.push(e);
  }
  // Chapters: the tab's own section names, or parts of about eight bars that end where a line of tab ends.
  const sections: TabSection[] = [];
  const firstBar = (bi: number) => bars.findIndex((b) => b.block === bi);
  const labelled = blocks.some((b) => b.label);
  blocks.forEach((blk, bi) => {
    const from = firstBar(bi);
    if (from < 0) return;
    const cur = sections.at(-1);
    const startNew = labelled ? !!blk.label || !cur : !cur || cur.to - cur.from + 1 >= 8;
    if (startNew) sections.push({ name: labelled ? blk.label ?? 'Opening' : `Part ${sections.length + 1}`, from, to: from });
    sections.at(-1)!.to = bars.reduce((m, b, i) => (b.block === bi ? i : m), from);
  });
  // Repeated section names get numbers (Verse, Verse 2).
  const seen = new Map<string, number>();
  for (const c of sections) {
    const k = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, k);
    if (k > 1 && !/\d$/.test(c.name)) c.name = `${c.name} ${k}`;
  }
  return { meter: [beatsPerBar, 4], bars: bars.length, events: merged, maxFret, ...(sections.length > 1 ? { sections } : {}) };
}

/**
 * An easier version of a tab: the melody (the top note) and the bass under
 * it, without the inner notes of each chord. For a beginner the bass sounds
 * only on the strong beats. The rhythm and the tune stay as written.
 */
export function easierTab(tab: Tab, strings: number, level: string): Tab {
  const beatsPerBar = tab.meter[0] === 12 ? 4 : tab.meter[0] === 6 ? 2 : tab.meter[0];
  const strong = (at: number) => {
    const t = Math.round((at % beatsPerBar) * 1000) / 1000;
    return t === 0 || (beatsPerBar === 4 && t === 2);
  };
  const isBass = (n: TabNote) => n.finger === 'p' || (n.finger === undefined && n.string < strings - 3);
  const events: TabEvent[] = [];
  for (const e of tab.events) {
    const top = e.notes.reduce((a, n) => (n.midi > a.midi ? n : a), e.notes[0]);
    const below = e.notes.filter((n) => n !== top && isBass(n));
    const bass = below.length ? below.reduce((a, n) => (n.midi < a.midi ? n : a)) : null;
    const keepBass = bass && (level !== 'beginner' || strong(e.at));
    // A lone bass note off the strong beats is left out for a beginner; a lone melody note always stays.
    if (e.notes.length === 1 && isBass(top) && level === 'beginner' && !strong(e.at)) continue;
    const notes = keepBass ? [bass!, top] : [top];
    events.push({ ...e, notes: notes.sort((a, b) => a.string - b.string) });
  }
  const maxFret = Math.max(0, ...events.flatMap((e) => e.notes.map((n) => n.fret)));
  return { ...tab, events, maxFret };
}
