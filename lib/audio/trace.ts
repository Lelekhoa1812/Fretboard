/** The last few seconds of pitch readings: how steady the player's intonation has been. */

export interface Reading {
  t: number;
  midi: number;
  cents: number;
}

export const TRACE_MS = 10_000;
/** A silence this long, or another note, starts a new line. */
const BREAK_MS = 350;

export function addReading(readings: Reading[], next: Reading | null, now: number): Reading[] {
  const kept = readings.filter((r) => now - r.t < TRACE_MS);
  if (next) kept.push(next);
  return kept;
}

export function segments(readings: Reading[]): Reading[][] {
  const out: Reading[][] = [];
  for (const r of readings) {
    const line = out[out.length - 1];
    const last = line?.[line.length - 1];
    if (last && last.midi === r.midi && r.t - last.t < BREAK_MS) line.push(r);
    else out.push([r]);
  }
  return out;
}

/** The usual offset and the share of readings in tune (within 5 cents). Null until there is enough to say. */
export function intonation(readings: Reading[]): { cents: number; inTune: number } | null {
  if (readings.length < 8) return null;
  const sorted = readings.map((r) => r.cents).sort((a, b) => a - b);
  return { cents: Math.round(sorted[sorted.length >> 1]), inTune: Math.round((readings.filter((r) => Math.abs(r.cents) <= 5).length / readings.length) * 100) };
}

export function intonationText(i: ReturnType<typeof intonation>): string {
  if (!i) return 'Play a few notes to see how your pitch holds.';
  const usual = Math.abs(i.cents) <= 5 ? 'Usually in tune' : `Usually ${Math.abs(i.cents)} cents ${i.cents > 0 ? 'sharp' : 'flat'}`;
  return `${usual}; within 5 cents ${i.inTune}% of the time.`;
}
