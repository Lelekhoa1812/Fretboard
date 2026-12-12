import { getTuning, type Tuning } from '../theory/instruments';
import { mod12, noteFromPc, noteId } from '../theory/notes';
import { pitchToMidi, placeLine, readAsciiTab, tabText, type Tab } from '../music/tab';

/**
 * The Playground's music: notes on tracks, timed in beats (quarter notes). Everything the user
 * writes (tab, note text, the grid) or records turns into this, and playback, the falling-notes
 * stage and the tab view all read from it.
 */

export interface PNote {
  midi: number;
  /** Start, in beats from the beginning. */
  start: number;
  /** Length in beats. */
  dur: number;
  track: number;
  /** Where a string player stops it, when the note came from tab or a neck. */
  string?: number;
  fret?: number;
}

export interface Track {
  id: number;
  name: string;
  /** Voice from lib/audio/voices. */
  voice: string;
  /** The instrument it is written for (decides tab or keys, and its range). */
  instrument: string;
  tuning: string;
  muted?: boolean;
}

export interface Score {
  title: string;
  bpm: number;
  /** Beats per bar and the note that gets the beat (3/8 is [3, 8]). */
  meter: [number, number];
  tracks: Track[];
  notes: PNote[];
  /** Where the piece came from, shown with it: composer, and the credit its licence asks for. */
  info?: { composer?: string; credit?: string; url?: string };
  /**
   * Its tracks for one instrument are different players' parts (a guitar duet, a string quartet's
   * two violins), not the voices or hands of one player: each is placed and learned on its own.
   */
  ensemble?: boolean;
}

/** Track colours on the stage: the first two read as right and left hand, like a lesson video. */
export const TRACK_COLOURS = ['#ffd84a', '#ff4f8b', '#4fd2ff', '#9dff6a', '#ff9d3d', '#c18bff'];
export const trackColour = (i: number) => TRACK_COLOURS[i % TRACK_COLOURS.length];

/** Length of one bar in beats (quarter notes): 3/8 is 1.5, 6/8 is 3. */
export const barBeats = (meter: [number, number]) => (meter[0] * 4) / meter[1];

export const scoreEnd = (s: Score) => s.notes.reduce((e, n) => Math.max(e, n.start + n.dur), 0);

export function emptyScore(voice = 'piano', instrument = 'piano', tuning = 'standard'): Score {
  return { title: 'Untitled', bpm: 90, meter: [4, 4], tracks: [{ id: 0, name: 'Track 1', voice, instrument, tuning }], notes: [] };
}

const name = (m: number) => `${noteId(noteFromPc(mod12(m), 'sharps'))}${Math.floor(m / 12) - 1}`;
export const midiName = name;

/**
 * Notes written as text, one token per note or chord, each with its length in beats:
 * "C4 D4:0.5 E4:1.5 r:1 C4+E4+G4:2". A plain token lasts as long as the one before
 * (one beat to start); r is a rest; + joins notes struck together; bar lines are ignored.
 */
export function readNoteText(text: string, track = 0): { notes: PNote[]; beats: number } | { error: string } {
  const notes: PNote[] = [];
  const bad: string[] = [];
  let t = 0;
  let last = 1;
  for (const tok of text.replace(/\[([^\]]*)\]/g, (_, inner: string) => inner.trim().split(/\s+/).join('+')).split(/[\s,|]+/).filter(Boolean)) {
    const m = /^([^:]+)(?::(\d*\.?\d+)(?:\/(\d+))?)?$/.exec(tok);
    if (!m) {
      bad.push(tok);
      continue;
    }
    const beats = m[2] ? Number(m[2]) / (m[3] ? Number(m[3]) : 1) : last;
    if (!(beats > 0 && beats <= 32)) {
      bad.push(tok);
      continue;
    }
    if (/^(r|rest|-)$/i.test(m[1])) {
      t += beats;
      last = beats;
      continue;
    }
    const pitches = m[1].split('+').map((p) => pitchToMidi(p.trim()));
    if (pitches.some((p) => p === null || p < 12 || p > 120)) {
      bad.push(tok);
      continue;
    }
    for (const p of pitches) notes.push({ midi: p!, start: t, dur: beats, track });
    t += beats;
    last = beats;
  }
  if (bad.length) return { error: `I could not read ${bad.slice(0, 5).map((b) => `"${b}"`).join(', ')}. Write a pitch with its octave and an optional length in beats: C4, D#4:0.5, C4+E4+G4:2, r:1 for a rest.` };
  return { notes, beats: t };
}

/** One track's notes back as text, chords joined with +, rests where nothing sounds. */
export function noteText(notes: PNote[], meter: [number, number] = [4, 4]): string {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.midi - b.midi);
  const groups: { start: number; dur: number; midis: number[] }[] = [];
  for (const n of sorted) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g.start - n.start) < 1e-6) {
      g.midis.push(n.midi);
      g.dur = Math.min(g.dur, n.dur);
    } else groups.push({ start: n.start, dur: n.dur, midis: [n.midi] });
  }
  const bar = barBeats(meter);
  const fmt = (b: number) => String(Math.round(b * 1000) / 1000);
  const out: string[] = [];
  let t = 0;
  let last = 1;
  let barNo = 1;
  const push = (tok: string, beats: number) => {
    out.push(beats === last ? tok : `${tok}:${fmt(beats)}`);
    last = beats;
    t += beats;
    while (t >= bar * barNo - 1e-6) {
      out.push('|');
      barNo++;
    }
  };
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.start > t + 1e-6) push('r', g.start - t);
    const next = groups[i + 1]?.start ?? g.start + g.dur;
    // A note that overlaps the next is written up to where the next begins.
    push(g.midis.map(name).join('+'), Math.max(0.0625, Math.min(g.dur, next - g.start) || g.dur));
  }
  if (out[out.length - 1] === '|') out.pop();
  return out.join(' ');
}

/** A pasted ASCII tab as notes, keeping each note's string and fret. */
export function readTabText(text: string, tuning: Tuning, meter: [number, number] = [4, 4], track = 0): { notes: PNote[] } | { error: string } {
  const tab = readAsciiTab(text, tuning, barBeats(meter));
  if ('error' in tab) return tab;
  return { notes: tabNotes(tab, track) };
}

export function tabNotes(tab: Tab, track = 0): PNote[] {
  return tab.events.flatMap((e) => e.notes.map((n) => ({ midi: n.midi, start: e.at, dur: e.dur, track, string: n.string, fret: n.fret })));
}

/**
 * A track written out as ASCII tab for its instrument. Notes recorded or written without a
 * position are placed where a player would reach them, low on the neck.
 */
export function tabOf(notes: PNote[], instrument: string, tuningId: string, meter: [number, number] = [4, 4]): string {
  const tuning = getTuning(instrument, tuningId);
  if (!tuning.strings.length || !notes.length) return '';
  const byStart = new Map<number, PNote[]>();
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const k = Math.round(n.start * 1000) / 1000;
    byStart.set(k, [...(byStart.get(k) ?? []), n]);
  }
  const bar = barBeats(meter);
  const groups = [...byStart.entries()].map(([at, g]) => ({ at, g: g.sort((a, b) => a.midi - b.midi) }));
  const known = (n: PNote) => n.string !== undefined && n.fret !== undefined && n.string < tuning.strings.length && tuning.strings[n.string] + n.fret === n.midi;
  // Single notes are placed together as one line, so the hand stays in a position like a player's.
  const singles = groups.filter((x) => x.g.length === 1 && !known(x.g[0]));
  const line = placeLine(singles.map((x) => x.g[0].midi), tuning, { maxFret: 15 });
  const lineAt = new Map(singles.map((x, i) => [x.at, line[i]]));
  const events: Tab['events'] = [];
  for (const { at, g } of groups) {
    const placed: ({ string: number; fret: number } | null)[] = g.every(known)
      ? g.map((n) => ({ string: n.string!, fret: n.fret! }))
      : g.length === 1
        ? [lineAt.get(at) ?? null]
        : chordPlaces(g.map((n) => n.midi), tuning);
    const notesHere = placed.flatMap((p, i) => (p ? [{ string: p.string, fret: p.fret, midi: g[i].midi }] : []));
    if (notesHere.length) events.push({ at, dur: Math.min(...g.map((n) => n.dur)), notes: notesHere, bar: Math.floor(at / bar + 1e-6) });
  }
  const names = tuning.strings.map((m, i) => {
    const n = noteId(noteFromPc(mod12(m), 'sharps'));
    return i === tuning.strings.length - 1 && n === 'E' ? 'e' : n;
  });
  return tabText({ meter, bars: (events[events.length - 1]?.bar ?? 0) + 1, events, maxFret: Math.max(0, ...events.flatMap((e) => e.notes.map((n) => n.fret))) }, tuning, names);
}

/**
 * Notes struck together, each on its own string, with the smallest stretch of the hand.
 * A note no string can reach (too low, or the strings run out) is left out.
 */
export function chordPlaces(midis: number[], tuning: Tuning, maxFret = 15): ({ string: number; fret: number } | null)[] {
  const options = midis.map((m) => tuning.strings.flatMap((open, string) => (m - open >= 0 && m - open <= maxFret ? [{ string, fret: m - open }] : [])));
  let best: { cost: number; pick: ({ string: number; fret: number } | null)[] } = { cost: Infinity, pick: midis.map(() => null) };
  const pick: ({ string: number; fret: number } | null)[] = [];
  const walk = (i: number, used: Set<number>) => {
    if (i === midis.length) {
      const fretted = pick.filter((p): p is { string: number; fret: number } => !!p && p.fret > 0).map((p) => p.fret);
      const span = fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0;
      const missing = pick.filter((p) => !p).length;
      const cost = missing * 100 + (span > 4 ? 50 : span) + fretted.reduce((a, f) => a + f * 0.05, 0);
      if (cost < best.cost) best = { cost, pick: [...pick] };
      return;
    }
    for (const o of options[i]) {
      if (used.has(o.string)) continue;
      pick.push(o);
      used.add(o.string);
      walk(i + 1, used);
      used.delete(o.string);
      pick.pop();
    }
    pick.push(null);
    walk(i + 1, used);
    pick.pop();
  };
  walk(0, new Set());
  return best.pick;
}

/** Snaps starts and lengths to a grid (0.25 = sixteenth notes), keeping every note at least one step long. */
export function quantise(notes: PNote[], step = 0.25): PNote[] {
  const q = (x: number) => Math.round(x / step) * step;
  return notes.map((n) => ({ ...n, start: Math.max(0, q(n.start)), dur: Math.max(step, q(n.dur)) }));
}

/** Notes sounding at a beat, for lighting keys and strings. */
export function soundingAt(notes: PNote[], beat: number): PNote[] {
  return notes.filter((n) => n.start <= beat + 1e-6 && beat < n.start + n.dur - 0.02);
}

const SAVE_KEY = 'fretboard.playground.v1';

export function loadScores(): Score[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isScore) : [];
  } catch {
    return [];
  }
}

export function saveScores(scores: Score[]) {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(scores.slice(0, 50)));
  } catch {
    /* storage full or blocked: the score stays only on screen */
  }
}

/** A score read from storage or a file is checked before use: it is data, not trusted code. */
export function isScore(v: unknown): v is Score {
  const s = v as Score;
  return (
    !!s &&
    typeof s.title === 'string' &&
    typeof s.bpm === 'number' &&
    Array.isArray(s.meter) &&
    Array.isArray(s.tracks) &&
    s.tracks.length > 0 &&
    s.tracks.every((t) => typeof t.voice === 'string' && typeof t.instrument === 'string') &&
    Array.isArray(s.notes) &&
    s.notes.every((n) => Number.isFinite(n.midi) && Number.isFinite(n.start) && Number.isFinite(n.dur) && n.dur > 0 && Number.isInteger(n.track))
  );
}

/** Where the Playground keeps the score on screen between visits. */
export const CURRENT_KEY = 'fretboard.playground.current';
/** Fired to show a score in the Playground from anywhere in the app (a coach card, a piece button). */
export const OPEN_EVENT = 'fretboard:playground-open';

/** A piece handed to the Playground before it was on screen, read once when it opens. */
export const INCOMING_KEY = 'fretboard.playground.incoming';

/** A piece sent to the Playground, and the instrument to learn it on (else the piece's own). */
export interface Incoming {
  score: Score;
  instrument?: string;
  /** A suite's or sonata's movements, score being the first. */
  movements?: Array<{ name: string; score: Score }>;
}

/** Kept here when session storage is full, for the Playground on this page to take. */
let held: Incoming | null = null;

/** Put a piece in the Playground to learn, and switch to it. */
export function openInPlayground(score: Score, instrument?: string, movements?: Incoming['movements']) {
  const detail: Incoming = { score, instrument, ...(movements?.length ? { movements } : {}) };
  held = null;
  try {
    sessionStorage.setItem(INCOMING_KEY, JSON.stringify(detail));
  } catch {
    held = detail;
  }
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail }));
}

/** Takes what was sent before the Playground opened, once. */
export function takeIncoming(): Incoming | null {
  let got: Incoming | null = null;
  try {
    const raw = sessionStorage.getItem(INCOMING_KEY);
    if (raw) {
      sessionStorage.removeItem(INCOMING_KEY);
      got = readIncoming(JSON.parse(raw));
    }
  } catch {
    /* unreadable: fall back to what this page kept */
  }
  got ??= held;
  held = null;
  return got;
}

/** Marks what was sent as received, so it does not open again when the Playground next mounts. */
export function clearIncoming() {
  held = null;
  try {
    sessionStorage.removeItem(INCOMING_KEY);
  } catch {
    /* nothing kept */
  }
}

/** Reads what was sent: the current shape, or a bare score from before it carried an instrument. */
export function readIncoming(x: unknown): Incoming | null {
  if (isScore(x)) return { score: x };
  const o = x as Partial<Incoming> | null;
  if (!o || !isScore(o.score)) return null;
  const movements = Array.isArray(o.movements) ? o.movements.filter((m) => m && typeof m.name === 'string' && isScore(m.score)).slice(0, 40) : [];
  return { score: o.score, instrument: typeof o.instrument === 'string' ? o.instrument : undefined, ...(movements.length > 1 ? { movements } : {}) };
}

/** The keys a score needs, padded to whole octaves, never fewer than three. */
export function rangeFor(notes: PNote[]): [number, number] {
  if (!notes.length) return [48, 84];
  let lo = Math.min(...notes.map((n) => n.midi));
  let hi = Math.max(...notes.map((n) => n.midi));
  lo = Math.max(21, lo - (lo % 12));
  hi = Math.min(108, hi + (12 - (hi % 12)));
  while (hi - lo < 36) {
    if (lo > 36) lo -= 12;
    else hi += 12;
  }
  return [lo, Math.min(108, hi)];
}
