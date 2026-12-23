/** Tap-back: two bars of four to hear, then tap from memory. Times are in beats unless said. */

export type Difficulty = 'easy' | 'medium' | 'hard';

export const BEATS = 8;

/** Pieces a bar is built from: how many beats each takes, and where in them a note starts. */
type Cell = { beats: number; at: number[] };
const EASY: Cell[] = [
  { beats: 1, at: [0] },
  { beats: 1, at: [0] },
  { beats: 2, at: [0] },
];
const MEDIUM: Cell[] = [...EASY, { beats: 1, at: [0, 0.5] }, { beats: 1, at: [0, 0.5] }, { beats: 1, at: [] }];
const HARD: Cell[] = [...MEDIUM, { beats: 1, at: [0.5] }, { beats: 2, at: [0, 1.5] }, { beats: 2, at: [0, 0.5, 1.5] }, { beats: 1, at: [0, 0.25, 0.5] }];
const CELLS: Record<Difficulty, Cell[]> = { easy: EASY, medium: MEDIUM, hard: HARD };

export function makeRhythm(level: Difficulty, random: () => number = Math.random): number[] {
  const at: number[] = [];
  for (let beat = 0; beat < BEATS; ) {
    // Nothing runs over the bar line, and the first beat always sounds.
    const fits = CELLS[level].filter((c) => c.beats <= 4 - (beat % 4) && (beat > 0 || c.at[0] === 0));
    const cell = fits[Math.floor(random() * fits.length)];
    at.push(...cell.at.map((x) => beat + x));
    beat += cell.beats;
  }
  return at;
}

/** A phone and a speaker put this much lag on a tap at most, so that much steady lateness is not held against anyone. */
const ALLOWED_LAG = 0.15;
const WINDOW = 0.18;

export interface TapResult {
  hit: number;
  total: number;
  extra: number;
  /** The usual distance of the taps from the beat, in milliseconds; late is positive. */
  offsetMs: number | null;
  /** For each note of the rhythm, whether a tap answered it. */
  heard: boolean[];
}

/** `expected` and `taps` are in seconds on the same clock. */
export function scoreTaps(expected: number[], taps: number[]): TapResult {
  const nearest = (t: number) => expected.reduce((best, e) => (Math.abs(t - e) < Math.abs(t - best) ? e : best), expected[0]);
  const offsets = taps.map((t) => t - nearest(t)).filter((d) => Math.abs(d) < 0.35).sort((a, b) => a - b);
  const offset = offsets.length ? offsets[offsets.length >> 1] : null;
  const shift = offset === null ? 0 : Math.max(-ALLOWED_LAG, Math.min(ALLOWED_LAG, offset));
  const used = new Set<number>();
  const heard = expected.map((e) => {
    let best = -1;
    taps.forEach((t, i) => {
      if (used.has(i) || Math.abs(t - shift - e) > WINDOW) return;
      if (best < 0 || Math.abs(t - shift - e) < Math.abs(taps[best] - shift - e)) best = i;
    });
    if (best >= 0) used.add(best);
    return best >= 0;
  });
  return { hit: used.size, total: expected.length, extra: taps.length - used.size, offsetMs: offset === null ? null : Math.round(offset * 1000), heard };
}
