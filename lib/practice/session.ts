/**
 * The clock of a guided practice session: timed blocks run one after another.
 * Pure, so the card and the tests share it. Time only passes while running.
 */

export interface SessionClock {
  idx: number;
  /** Seconds left in the current block. */
  left: number;
  running: boolean;
  /** Seconds actually practised, per block. */
  spent: number[];
  done: boolean;
}

export type ClockAction =
  | { type: 'start' }
  | { type: 'pause' }
  | { type: 'tick'; seconds: number }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'extend'; seconds: number }
  | { type: 'finish' };

export function startClock(minutes: number[]): SessionClock {
  return { idx: 0, left: minutes[0] * 60, running: false, spent: minutes.map(() => 0), done: false };
}

export function clockReducer(minutes: number[]) {
  return (s: SessionClock, a: ClockAction): SessionClock => {
    if (s.done && a.type !== 'back') return s;
    switch (a.type) {
      case 'start':
        return { ...s, running: true };
      case 'pause':
        return { ...s, running: false };
      case 'extend':
        return { ...s, left: s.left + a.seconds };
      case 'finish':
        return { ...s, running: false, done: true };
      case 'back': {
        const idx = Math.max(0, s.done ? minutes.length - 1 : s.idx - 1);
        return { ...s, idx, left: minutes[idx] * 60, done: false };
      }
      case 'next':
        return s.idx + 1 >= minutes.length ? { ...s, running: false, done: true, left: 0 } : { ...s, idx: s.idx + 1, left: minutes[s.idx + 1] * 60 };
      case 'tick': {
        if (!s.running) return s;
        const used = Math.min(a.seconds, s.left);
        const spent = s.spent.map((x, i) => (i === s.idx ? x + used : x));
        const left = s.left - used;
        if (left > 0) return { ...s, left, spent };
        // The block is over: move on, and keep running so the session flows like a lesson.
        if (s.idx + 1 >= minutes.length) return { ...s, spent, left: 0, running: false, done: true };
        return { ...s, spent, idx: s.idx + 1, left: minutes[s.idx + 1] * 60 };
      }
    }
  };
}

export function mmss(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const KIND_LABEL: Record<string, string> = {
  warmup: 'Warm-up',
  technique: 'Technique',
  chords: 'Chords',
  changes: 'Chord changes',
  rhythm: 'Rhythm',
  scale: 'Scale',
  ear: 'Ear training',
  theory: 'Theory',
  song: 'Song',
};
