/**
 * The string-by-string tuner: each open string is measured against its own target, not against
 * whichever note is nearest, so a string a tone flat cannot read as in tune. No browser APIs.
 */

import { midiToHz } from '../theory/notes';

export const IN_TUNE_CENTS = 5;
/** How far a ticked string may drift before the tick comes off. */
const DRIFTED_CENTS = 15;
/** How long a string must hold before it counts, and the longest break within that. */
const HOLD_MS = 800;
const GAP_MS = 400;
/** A pure fifth (3:2) is this much wider than the equal-tempered one. */
const PURE_FIFTH_CENTS = 1200 * Math.log2(1.5) - 700;

export interface TuneString {
  midi: number;
  /** Offset from equal temperament, in cents. */
  cents: number;
  hz: number;
}

/** Whether every string is a fifth above the one before, as violin, viola and cello are. */
export const inFifths = (strings: number[]) => strings.length > 1 && strings.every((m, i) => i === 0 || m - strings[i - 1] === 7);

/** The string tuned first and from: the A, or the top string of a tuning without one. */
function anchor(strings: number[]): number {
  const a = strings.findIndex((m) => m % 12 === 9);
  return a >= 0 ? a : strings.length - 1;
}

export function tuneTargets(strings: number[], a4: number, pure: boolean): TuneString[] {
  const from = anchor(strings);
  const fifths = pure && inFifths(strings);
  return strings.map((midi, i) => {
    const cents = fifths ? (i - from) * PURE_FIFTH_CENTS : 0;
    return { midi, cents, hz: midiToHz(midi + cents / 100, a4) };
  });
}

/** The order to tune in: bowed strings from A outwards, everything else from the first string listed. */
export function tuneOrder(strings: number[], bowed: boolean): number[] {
  const all = strings.map((_, i) => i);
  if (!bowed || !inFifths(strings)) return all;
  const from = anchor(strings);
  return [from, ...all.slice(0, from).reverse(), ...all.slice(from + 1)];
}

/** The strings to sound together for one string: itself and its neighbour towards A. A sounds alone. */
export function referencePair(strings: number[], index: number): number[] {
  const from = anchor(strings);
  if (index === from) return [index];
  return index < from ? [index, index + 1] : [index - 1, index];
}

export interface StringReading {
  index: number;
  /** Cents from that string's target. */
  cents: number;
  state: 'in' | 'low' | 'high';
  /** Another string this sounds like, when it is nowhere near the chosen one. */
  soundsLike: number | null;
}

const centsFrom = (hz: number, target: TuneString) => 1200 * Math.log2(hz / target.hz);
const nearest = (hz: number, targets: TuneString[]) => targets.reduce((best, _, i) => (Math.abs(centsFrom(hz, targets[i])) < Math.abs(centsFrom(hz, targets[best])) ? i : best), 0);

/** Measures a pitch against the chosen string, or against the closest string when none is chosen. */
export function readString(hz: number, targets: TuneString[], picked: number | null): StringReading {
  const index = picked ?? nearest(hz, targets);
  const cents = Math.round(centsFrom(hz, targets[index]));
  const other = nearest(hz, targets);
  const soundsLike = other !== index && Math.abs(cents) > 150 && Math.abs(centsFrom(hz, targets[other])) <= 40 ? other : null;
  return { index, cents, state: Math.abs(cents) <= IN_TUNE_CENTS ? 'in' : cents < 0 ? 'low' : 'high', soundsLike };
}

/** What to do with the hand. */
export function adviceFor(cents: number, family: 'fretted' | 'bowed'): string {
  if (Math.abs(cents) <= IN_TUNE_CENTS) return 'In tune';
  if (cents > 250) return 'Far too high: loosen it now, before it can snap';
  if (cents < -250) return 'Very low: check it is the right string, then tighten slowly';
  const turn = cents < 0 ? 'Tighten' : 'Loosen';
  if (family === 'bowed') return Math.abs(cents) <= 50 ? `${turn} a little with the fine tuner` : `${turn} gently with the peg`;
  return Math.abs(cents) <= 50 ? `${turn} a little` : `${turn} the string`;
}

export function offBy(cents: number): string {
  const n = Math.abs(cents);
  if (!n) return '0 cents';
  const way = cents < 0 ? 'flat' : 'sharp';
  const semis = Math.round(n / 100);
  return n < 100 ? `${n} cent${n === 1 ? '' : 's'} ${way}` : `${semis} semitone${semis === 1 ? '' : 's'} ${way}`;
}

export interface TuneProgress {
  /** The string being tuned, or null to work out which one is being played. */
  picked: number | null;
  done: number[];
  reading: StringReading | null;
  hold: { index: number; good: boolean; since: number; last: number } | null;
  /** The string just finished, which may still be ringing. */
  ringing: number | null;
}

export const tuneStart = (order: number[], guided: boolean): TuneProgress => ({ picked: guided ? order[0] : null, done: [], reading: null, hold: null, ringing: null });

/** Takes the next pitch heard (null for silence) and returns where the tuning stands. */
export function tuneStep(s: TuneProgress, hz: number | null, t: number, targets: TuneString[], order: number[]): TuneProgress {
  if (hz === null) return s.hold && t - s.hold.last > GAP_MS ? { ...s, hold: null, ringing: null } : s;
  if (s.ringing !== null) {
    if (Math.abs(centsFrom(hz, targets[s.ringing])) < 50) return s;
    s = { ...s, ringing: null };
  }
  const reading = readString(hz, targets, s.picked);
  const { index } = reading;
  const ticked = s.done.includes(index);
  // Only two things are worth timing: a string settling into tune, and a ticked one gone out.
  const good = reading.state === 'in';
  const watch = good ? !ticked : ticked && Math.abs(reading.cents) > DRIFTED_CENTS && reading.soundsLike === null;
  if (!watch) return { ...s, reading, hold: null };
  const same = s.hold && s.hold.index === index && s.hold.good === good && t - s.hold.last <= GAP_MS;
  const hold = { index, good, since: same ? s.hold!.since : t, last: t };
  if (t - hold.since < HOLD_MS) return { ...s, reading, hold };
  if (!good) return { ...s, reading, hold: null, done: s.done.filter((i) => i !== index) };
  const done = [...s.done, index];
  if (s.picked === null) return { ...s, reading, hold: null, done };
  const next = order.find((i) => !done.includes(i));
  // Guided: on to the next string, without judging it by the one still sounding.
  return next === undefined ? { ...s, reading, hold: null, done } : { picked: next, done, reading: null, hold: null, ringing: index };
}
