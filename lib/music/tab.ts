import { identifyChord, parseChordSymbol } from '../theory/chords';
import type { Tuning } from '../theory/instruments';
import { mod12, parseNote, pc } from '../theory/notes';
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
  'jazz-comp': { name: 'Jazz chord-melody comp', meters: ['4/4'], perBeat: 1, steps: ['p+i+m+a', '-', 'i+m+a', '-'], level: 'advanced', how: 'Bass and chord together on 1, a lighter chord on 3; leave space. For walking feel, thumb plays a bass note on every beat.' },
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
  const alt = above[0] && above[0].string - bass.string <= 2 ? above[0] : bass;
  const top = above.slice(-3);
  while (top.length < 3) top.unshift(top[0] ?? bass);
  return { bass, alt, i: top[0], m: top[1], a: top[2] };
}

/** Fingerstyle accompaniment: one chord per bar (or per given beats), pattern repeated across it. */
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

export function fingerstyle(chords: Array<{ chord: string; beats?: number }>, patternId: string, tuning: Tuning, meter: [number, number] = [4, 4], position: 'open' | 'neck' = 'open'): Tab & { shapes: Array<{ chord: string; frets: string; position: string }> } {
  const pat = FINGER_PATTERNS[patternId] ?? FINGER_PATTERNS['pima-arpeggio'];
  const shapes = chooseShapes(chords.map((c) => c.chord), tuning, position);
  const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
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
  const seen = new Set<string>();
  const shapeList = chords.flatMap((c, i) => {
    const v = shapes[i];
    const key = `${c.chord}:${v?.id}`;
    if (!v || seen.has(key)) return [];
    seen.add(key);
    const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
    return [{ chord: parseChordSymbol(c.chord)?.symbol ?? c.chord, frets: v.frets.map((f) => (f === null ? 'x' : f)).join('-'), position: fretted.length && Math.min(...fretted) > 2 ? `fret ${Math.min(...fretted)}` : 'open position' }];
  });
  return { meter, bars: Math.ceil(at / beatsPerBar), events, maxFret, shapes: shapeList };
}

/** The chord each bar of a tab spells, for describing a pasted tab truthfully. */
export function barChords(tab: Tab): string[] {
  return Array.from({ length: tab.bars }, (_, b) => {
    const notes = tab.events.filter((e) => e.bar === b).flatMap((e) => e.notes);
    if (notes.length < 2) return '';
    const low = Math.min(...notes.map((n) => n.midi));
    const m = identifyChord(notes.map((n) => n.midi), { bassPc: mod12(low), pref: 'sharps' })[0];
    return m && m.score >= 0.6 && !m.missing.length ? m.chord.symbol : '';
  });
}

/**
 * A melody as tab; with chords, a chord-melody arrangement: the bass of each
 * chord on its first beat, the melody on the strings above it.
 */
export function melodyTab(melody: MelodyNote[], tuning: Tuning, opts: { meter?: [number, number]; chords?: Array<{ chord: string; beats?: number }>; maxFret?: number } = {}): Tab | { error: string } {
  const meter = opts.meter ?? [4, 4];
  const beatsPerBar = meter[0] === 12 ? 4 : meter[0] === 6 ? 2 : meter[0];
  const notes = melody.map((n) => ({ ...n, midi: /^rest$/i.test(n.pitch) ? null : pitchToMidi(n.pitch) }));
  const bad = notes.filter((n) => n.midi === null && !/^rest$/i.test(n.pitch)).map((n) => n.pitch);
  if (bad.length) return { error: `Unreadable pitches: ${[...new Set(bad)].join(', ')}. Write scientific pitch like E4, F#3, Bb5 (C4 is middle C; guitar sounds an octave below written music, so the low E string is E2).` };
  // A melody sits best between the third string and the top of the neck; leave room below it for the bass.
  const lowest = tuning.strings[0] + (opts.chords?.length ? 7 : 0);
  const highest = tuning.strings[tuning.strings.length - 1] + (opts.maxFret ?? 15);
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
  if (sounding0.length && folded > sounding0.length / 3) return { error: 'Too many notes are out of the guitar\'s range in different octaves. Write the melody in one octave, between E3 and E5.' };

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
  return { meter, bars: Math.ceil(total / beatsPerBar - 1e-9), events, maxFret: Math.max(0, ...events.flatMap((e) => e.notes.map((x) => x.fret))), ...(shift || folded ? { moved: `${shift ? `Moved ${shift > 0 ? 'up' : 'down'} ${Math.abs(shift) / 12} octave${Math.abs(shift) > 12 ? 's' : ''} to fit the guitar.` : ''}${folded ? ` ${folded} note${folded > 1 ? 's' : ''} moved by an octave to stay in range.` : ''}`.trim() } : {}) };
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
  const lines = text.split(/\r?\n/);
  const isRow = (l: string) => /^\s*[A-Ga-g][#b]?\s*[|:]?\s*[-|0-9xhpbr/\\~.()]{4,}/.test(l) || /^\s*\|?[-0-9xhpbr/\\~|]{6,}\s*$/.test(l);
  // Collect blocks of n consecutive string rows.
  const blocks: string[][] = [];
  for (let i = 0; i + n <= lines.length; ) {
    const run = lines.slice(i, i + n);
    if (run.every(isRow)) {
      blocks.push(run);
      i += n;
    } else i++;
  }
  if (!blocks.length) return { error: `No tab found: paste ${n} lines, one per string, high string first (e|--0--3--|).` };
  const events: TabEvent[] = [];
  let barIndex = 0;
  let maxFret = 0;
  for (const block of blocks) {
    // High string is written first; strip the name and leading bar.
    const rows = block.map((l) => l.replace(/^\s*[A-Ga-g][#b]?\s*[|:]?/, '').replace(/\s+$/, ''));
    const width = Math.max(...rows.map((r) => r.length));
    const padded = rows.map((r) => r.padEnd(width, '-'));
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
      const span = hi - lo;
      // Snap each column to the nearest eighth note of the bar.
      const snap = (c: number) => Math.round(((c - lo) / span) * beatsPerBar * 2) / 2;
      keys.forEach((c, k) => {
        const at = snap(c);
        const next = k + 1 < keys.length ? snap(keys[k + 1]) : beatsPerBar;
        const notes = cols.get(c)!.sort((x, y) => x.string - y.string);
        events.push({ at: barIndex * beatsPerBar + at, dur: Math.max(0.5, next - at), notes, bar: barIndex });
      });
      barIndex++;
    }
  }
  if (!events.length) return { error: 'The tab lines have no fret numbers.' };
  // Two columns that snapped to one eighth play together.
  const merged: TabEvent[] = [];
  for (const e of events) {
    const last = merged.at(-1);
    if (last && Math.abs(last.at - e.at) < 1e-6) last.notes.push(...e.notes.filter((x) => !last.notes.some((y) => y.string === x.string)));
    else merged.push(e);
  }
  return { meter: [beatsPerBar, 4], bars: barIndex, events: merged, maxFret };
}
