/** The part of a recording that goes round: seconds from its start. */

export interface Loop {
  from: number;
  to: number;
}

/** Shorter than this is a stutter, not a passage. */
const SHORTEST = 1;

/** A loop with one end moved to `at`. An end pushed past the other takes it along. */
export function moveLoop(loop: Loop, end: 'from' | 'to', at: number, duration: number): Loop {
  const clamp = (t: number) => Math.max(0, Math.min(duration, t));
  if (end === 'from') {
    const from = clamp(Math.min(at, duration - SHORTEST));
    return { from, to: loop.to - from >= SHORTEST ? loop.to : duration };
  }
  const to = clamp(Math.max(at, SHORTEST));
  return { from: to - loop.from >= SHORTEST ? loop.from : 0, to };
}

/** "1:05.3" */
export function clock(seconds: number): string {
  const tenths = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
}
