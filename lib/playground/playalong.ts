import type { PNote } from './score';

/**
 * Scoring "Play along": which of the learner's notes were heard, how early or late, and which
 * bars need work. Results are kept per piece on this device.
 */

/** How far from its time a note may arrive and still be that note, in seconds. */
export const WINDOW = { keys: 0.17, mic: 0.4 };
/** Closer than this is "on time": about what a microphone reading can tell. */
const ON_TIME = 0.15;

export interface Pass {
  /** Each note heard, with how late it came in seconds (negative: early). */
  hits: Map<PNote, number>;
}
export const newPass = (): Pass => ({ hits: new Map() });

/**
 * Credits the nearest unheard note of this pitch to what was played at `beat`. False if none was
 * due. A microphone often reads a note an octave out, so for one the same note in another octave
 * will do when the written one is not due.
 */
export function credit(pass: Pass, notes: PNote[], midi: number, beat: number, secondsPerBeat: number, window: number, anyOctave = false): boolean {
  let best: PNote | null = null;
  const away = (n: PNote) => Math.abs(n.start - beat) + (n.midi === midi ? 0 : 1000);
  for (const n of notes) {
    const pitch = anyOctave ? (n.midi - midi) % 12 === 0 : n.midi === midi;
    if (!pitch || pass.hits.has(n) || Math.abs(n.start - beat) * secondsPerBeat > window) continue;
    if (!best || away(n) < away(best)) best = n;
  }
  if (best) pass.hits.set(best, (beat - best.start) * secondsPerBeat);
  return !!best;
}

/**
 * The learner's notes a microphone can judge: not those the app itself is sounding at the same
 * moment and pitch, which the speakers would play into it.
 */
export function tellable(mine: PNote[], others: PNote[]): PNote[] {
  return mine.filter((n) => !others.some((o) => o.midi === n.midi && o.start < n.start + 0.1 && o.start + o.dur > n.start + 0.05));
}

export interface Result {
  hit: number;
  total: number;
  /** The middle offset of the notes heard, in milliseconds; null with too few to say. */
  offsetMs: number | null;
  /** Bars (from 0) with a note that was not heard, the worst first. */
  weak: number[];
}

export function result(pass: Pass, notes: PNote[], barLength: number): Result {
  const late = notes.filter((n) => pass.hits.has(n)).map((n) => pass.hits.get(n)!).sort((a, b) => a - b);
  const missed = new Map<number, number>();
  for (const n of notes)
    if (!pass.hits.has(n)) {
      const bar = Math.floor(n.start / barLength + 1e-6);
      missed.set(bar, (missed.get(bar) ?? 0) + 1);
    }
  return {
    hit: late.length,
    total: notes.length,
    offsetMs: late.length >= 4 ? Math.round(late[late.length >> 1] * 1000) : null,
    weak: [...missed].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([bar]) => bar),
  };
}

export function timingText(offsetMs: number | null): string {
  if (offsetMs === null) return '';
  if (Math.abs(offsetMs) <= ON_TIME * 1000) return 'On time.';
  return `About ${Math.round(Math.abs(offsetMs) / 10) * 10} ms ${offsetMs > 0 ? 'late' : 'early'}.`;
}

export const RESULTS_KEY = 'fretboard.playalong.v1';
export interface SavedPass {
  at: number;
  hit: number;
  total: number;
  /** The best share of notes heard so far, 0 to 1. */
  best: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
export function loadResults(store: Store): Record<string, SavedPass> {
  try {
    const raw = JSON.parse(store.getItem(RESULTS_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw as Record<string, SavedPass>).filter(([, r]) => !!r && [r.at, r.hit, r.total, r.best].every(Number.isFinite)));
  } catch {
    return {};
  }
}

/** Keeps the latest pass of a piece and its best. The 200 most recent pieces are enough. */
export function saveResult(store: Store, piece: string, r: Result, at = Date.now()): SavedPass {
  const all = loadResults(store);
  const share = r.total ? r.hit / r.total : 0;
  const next = { at, hit: r.hit, total: r.total, best: Math.max(share, all[piece]?.best ?? 0) };
  all[piece] = next;
  try {
    store.setItem(RESULTS_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 200))));
  } catch {
    /* storage full or blocked: shown now, not kept */
  }
  return next;
}
