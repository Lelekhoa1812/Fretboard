/**
 * Checks every open string from one strum. Each string is looked for at its own partials, lowest
 * string first; what one string explains is not counted for the next. Where strings share their
 * partials (a guitar's two E strings), only a note that no other string accounts for says anything.
 * No browser APIs.
 */

import { fft } from './detect';

/** About a second and a half of sound: long enough to tell apart notes a couple of hertz apart. */
export const STRUM_SAMPLES = 65536;

/** A strum hides small errors, so it is judged less finely than a single string. */
export const STRUM_CENTS = 12;

export interface StringCheck {
  index: number;
  /** 'shared': nothing sounds wrong, but this string cannot be heard apart from the others. */
  state: 'ok' | 'off' | 'shared' | 'silent';
  cents: number | null;
}

interface Peak {
  hz: number;
  mag: number;
}

const SEARCH_CENTS = 70;
const MAX_HZ = 2000;
const cents = (hz: number, of: number) => 1200 * Math.log2(hz / of);

function peaksOf(frame: Float32Array, sampleRate: number): Peak[] {
  let n = 1;
  while (n < frame.length) n <<= 1;
  n <<= 1; // zero-padded, for a finer reading of each peak
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < frame.length; i++) re[i] = frame[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frame.length - 1)));
  fft(re, im);
  const top = Math.ceil((MAX_HZ * 1.05 * n) / sampleRate);
  const mag = new Float32Array(top + 2);
  let max = 0;
  for (let k = 0; k <= top + 1; k++) {
    mag[k] = Math.hypot(re[k], im[k]);
    if (mag[k] > max) max = mag[k];
  }
  const peaks: Peak[] = [];
  for (let k = 2; k <= top; k++) {
    // The floor sits above the window's own side ripples.
    if (mag[k] < max * 0.035 || mag[k] <= mag[k - 1] || mag[k] < mag[k + 1]) continue;
    const a = Math.log(mag[k - 1] + 1e-9);
    const b = Math.log(mag[k] + 1e-9);
    const c = Math.log(mag[k + 1] + 1e-9);
    const den = a - 2 * b + c;
    peaks.push({ hz: ((k + (den === 0 ? 0 : (0.5 * (a - c)) / den)) * sampleRate) / n, mag: mag[k] });
  }
  return peaks;
}

/** Whether a peak is where another string, at this pitch, would put one of its partials. */
function explains(f0: number, hz: number, resolution: number): boolean {
  const k = Math.round(hz / f0);
  if (k < 1 || k > 12) return false;
  // Stiff strings run their upper partials sharp, so the allowance grows with the partial.
  return Math.abs(hz - k * f0) <= Math.max(resolution, k * f0 * (2 ** ((3 + k) / 1200) - 1));
}

/** The largest set of readings, two at least, that lie close together. */
function agreeing(found: { cents: number; weight: number }[]) {
  let best: typeof found = [];
  for (const f of found) {
    const group = found.filter((g) => Math.abs(g.cents - f.cents) <= STRUM_CENTS);
    if (group.length > best.length) best = group;
  }
  return best.length > 1 ? best : [];
}

/** The weighted middle value. */
function median(found: { cents: number; weight: number }[]): number {
  const sorted = [...found].sort((a, b) => a.cents - b.cents);
  let half = sorted.reduce((sum, f) => sum + f.weight, 0) / 2;
  for (const f of sorted) if ((half -= f.weight) <= 0) return f.cents;
  return sorted[sorted.length - 1].cents;
}

/** Each string's verdict in the order given, or null when the sound is too faint to judge. */
export function checkStrum(frame: Float32Array, sampleRate: number, targets: number[]): StringCheck[] | null {
  let power = 0;
  for (let i = 0; i < frame.length; i++) power += frame[i] * frame[i];
  if (Math.sqrt(power / frame.length) < 0.006) return null;

  const peaks = peaksOf(frame, sampleRate);
  const resolution = (1.5 * sampleRate) / frame.length;
  // Where each string is believed to be: its target until it has been measured.
  const actual = [...targets];
  const checks: StringCheck[] = targets.map((_, index) => ({ index, state: 'silent', cents: null }));

  const measured = new Set<number>();
  for (const i of targets.map((_, i) => i).sort((a, b) => targets[a] - targets[b])) {
    measured.add(i);
    // A stray note that could be a lower partial of a string still to be measured is left to it.
    const later = (hz: number, h: number) =>
      targets.some((f0, j) => !measured.has(j) && Math.round(hz / f0) < h && Math.round(hz / f0) >= 1 && Math.abs(cents(hz, Math.round(hz / f0) * f0)) <= SEARCH_CENTS);
    const explained = (hz: number) => actual.some((f0, j) => j !== i && explains(f0, hz, resolution));
    const found: { cents: number; weight: number }[] = [];
    let shared = false;
    for (let h = 1; h <= 5 && h * targets[i] <= MAX_HZ; h++) {
      const near = peaks.filter((p) => Math.abs(cents(p.hz, h * targets[i])) <= SEARCH_CENTS);
      const own = near.filter((p) => !explained(p.hz) && !later(p.hz, h));
      if (own.length) {
        const best = own.reduce((a, b) => (b.mag > a.mag ? b : a));
        found.push({ cents: cents(best.hz, h * targets[i]), weight: best.mag / h });
      } else if (near.some((p) => Math.abs(cents(p.hz, h * targets[i])) <= STRUM_CENTS)) {
        shared = true;
      }
    }
    // Its own note is one another string makes too, so one stray overtone proves nothing about it:
    // two have to tell the same story.
    const doubled = explained(targets[i]);
    const evidence = doubled ? agreeing(found) : found;
    if (evidence.length) {
      const c = Math.round(median(evidence));
      checks[i] = { index: i, state: Math.abs(c) <= STRUM_CENTS ? 'ok' : 'off', cents: c };
      actual[i] = targets[i] * 2 ** (c / 1200);
    } else if (doubled && (shared || found.length)) {
      checks[i].state = 'shared';
    }
  }
  return checks;
}

/** The result in a sentence or two. */
export function strumSummary(checks: StringCheck[], names: string[]): { good: boolean; title: string; detail: string } {
  const list = (xs: StringCheck[]) => {
    const said = xs.map((c) => names[c.index]);
    return said.length < 2 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
  };
  const off = checks.filter((c) => c.state === 'off');
  const silent = checks.filter((c) => c.state === 'silent');
  const shared = checks.filter((c) => c.state === 'shared');
  if (off.length)
    return {
      good: false,
      title: off.length === 1 ? `The ${names[off[0].index]} string sounds ${off[0].cents! < 0 ? 'flat' : 'sharp'}` : `${off.length} strings sound out of tune`,
      detail: 'Tune it on its own, then strum again.',
    };
  if (silent.length > checks.length / 3) return { good: false, title: 'I did not catch the whole strum', detail: 'Strum every open string once, a bit harder, and let them ring.' };
  if (silent.length)
    return { good: false, title: `I did not hear the ${list(silent)} string${silent.length > 1 ? 's' : ''}`, detail: 'It may be muted or well out of tune. Pluck it alone, or strum again.' };
  return {
    good: true,
    title: 'Sounds right. Ready to play!',
    detail: shared.length
      ? `The ${list(shared)} string${shared.length > 1 ? 's share their notes' : ' shares its notes'} with others, so there I can only say nothing clashes.`
      : 'Every open string came through in tune.',
  };
}
