/**
 * The tuning coach: turns what the tuner hears into one short instruction. It cannot know which
 * way a player's peg turns, so it watches the pitch and says when it is moving the wrong way.
 * No browser APIs.
 */

import { IN_TUNE_CENTS, offBy, type TuneProgress } from './tuner';

/** What the microphone is getting: nothing, too faint, sound without a note, or a note. */
export type Heard = 'silent' | 'quiet' | 'unclear' | 'clear';

export interface Tip {
  kind: 'start' | 'cheer' | 'hold' | 'good' | 'other' | 'wrong' | 'passed' | 'far' | 'turn' | 'again' | 'quiet' | 'unclear';
  title: string;
  detail: string;
  /** Which way the pitch has to go. */
  way: 'up' | 'down' | null;
  mood: 'wait' | 'adjust' | 'good' | 'warn';
}

export interface CoachMemory {
  tip: Tip;
  /** When the tip last changed its kind, so it does not flicker. */
  since: number;
  /** Recent pitches of one string, to tell which way it is moving. */
  trail: { t: number; index: number; cents: number }[];
  movement: { kind: 'closer' | 'wrong' | 'passed'; until: number } | null;
  done: number[];
  cheerUntil: number;
  /** When the last clear note, faint sound or muddle began or was heard. */
  lastClear: number | null;
  quietSince: number | null;
  unclearSince: number | null;
}

export interface CoachInput {
  t: number;
  heard: Heard;
  progress: TuneProgress;
  /** What to call each string ("low E"). */
  names: string[];
  family: 'fretted' | 'bowed';
  /** The order strings are tuned in. */
  order: number[];
}

/** Strings of the same note are told apart as low and high. */
export function stringLabels(strings: number[], name: (pc: number) => string): string[] {
  return strings.map((m) => {
    const same = strings.filter((x) => x % 12 === m % 12);
    const label = name(m % 12);
    if (same.length < 2) return label;
    return m === Math.min(...same) ? `low ${label}` : m === Math.max(...strings) ? `high ${label}` : label;
  });
}

const waiting: Tip = { kind: 'start', title: 'Pluck any string', detail: 'I am listening.', way: null, mood: 'wait' };

export const coachStart = (): CoachMemory => ({ tip: waiting, since: 0, trail: [], movement: null, done: [], cheerUntil: 0, lastClear: null, quietSince: null, unclearSince: null });

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
};

/** Compares the pitch now with the pitch a moment (or a pluck) ago. */
function movementOf(trail: CoachMemory['trail'], t: number): 'closer' | 'wrong' | 'passed' | null {
  const now = trail.filter((r) => t - r.t <= 300).map((r) => r.cents);
  const before = trail.filter((r) => t - r.t >= 700).slice(-5).map((r) => r.cents);
  if (now.length < 2 || !before.length) return null;
  const a = median(before);
  const b = median(now);
  if (Math.sign(a) !== Math.sign(b) && Math.abs(a) > 15 && Math.abs(b) > IN_TUNE_CENTS) return 'passed';
  const grew = Math.abs(b) - Math.abs(a);
  if (grew >= 15 && Math.abs(b) > 15) return 'wrong';
  return grew <= -10 ? 'closer' : null;
}

function adjust(cents: number, family: 'fretted' | 'bowed', movement: CoachMemory['movement']): Tip {
  const way = cents < 0 ? 'up' : 'down';
  const turn = cents < 0 ? 'tighten' : 'loosen';
  const flat = cents < 0 ? 'flat' : 'sharp';
  const size = Math.abs(cents);
  if (cents > 250) return { kind: 'far', mood: 'warn', way, title: 'Way too high: loosen it now', detail: 'Ease it off before the string can snap.' };
  if (cents < -250) return { kind: 'far', mood: 'warn', way, title: 'Very low: tighten slowly', detail: `${offBy(cents)}. Check you are on the right string.` };
  if (movement?.kind === 'wrong') return { kind: 'wrong', mood: 'warn', way, title: 'Other way! Turn it back', detail: `It is drifting further ${flat}.` };
  if (movement?.kind === 'passed') return { kind: 'passed', mood: 'adjust', way, title: 'Just went past: ease back', detail: `Now ${offBy(cents)}.` };
  const tool = family === 'bowed' ? (size <= 50 ? ' Use the fine tuner.' : ' Use the peg, gently.') : '';
  const below = way === 'down' && size > 15 ? ' Go a touch below the note, then tighten up to it.' : '';
  const yes = movement?.kind === 'closer' ? 'Yes, that way. ' : '';
  const amount = size >= 100 ? `About ${offBy(cents)}.` : `${offBy(cents)}.`;
  const title =
    size <= 15
      ? `So close: a tiny turn ${way}`
      : size <= 50
        ? `A little ${cents < 0 ? 'low' : 'high'}: ${turn} a bit`
        : `Too ${cents < 0 ? 'low' : 'high'}: ${turn} it`;
  return { kind: 'turn', mood: 'adjust', way, title, detail: `${yes}${amount}${tool}${below}` };
}

export function coachStep(m: CoachMemory, input: CoachInput): CoachMemory {
  const { t, heard, progress, names, family, order } = input;
  const verb = family === 'bowed' ? 'Bow' : 'Pluck';
  const { reading } = progress;
  const next = order.find((i) => !progress.done.includes(i));
  const lastClear = heard === 'clear' ? t : m.lastClear;
  const quietSince = heard === 'quiet' ? (m.quietSince ?? t) : null;
  const unclearSince = heard === 'unclear' ? (m.unclearSince ?? t) : null;
  const memory = { ...m, lastClear, quietSince, unclearSince, done: progress.done };
  const say = (tip: Tip, patch: Partial<CoachMemory> = {}): CoachMemory => {
    // A new kind of tip waits half a second, so the words can be read. Good news and warnings do not.
    const urgent = tip.mood === 'good' || tip.mood === 'warn' || tip.kind === 'start';
    if (tip.kind !== m.tip.kind && !urgent && m.tip.kind !== 'start' && t - m.since < 500) return { ...memory, ...patch };
    return { ...memory, tip, since: tip.kind === m.tip.kind ? m.since : t, ...patch };
  };

  const ticked = progress.done.find((i) => !m.done.includes(i));
  if (ticked !== undefined) {
    const all = next === undefined;
    return say(
      all
        ? { kind: 'cheer', mood: 'good', way: null, title: 'All in tune. Lovely work!', detail: 'Go round once more: tuning one string can move another.' }
        : { kind: 'cheer', mood: 'good', way: null, title: `Lovely, the ${names[ticked]} string is in tune`, detail: `Now ${verb.toLowerCase()} the ${names[progress.picked ?? next]} string.` },
      { cheerUntil: t + 2200, trail: [], movement: null },
    );
  }

  // With a string just finished still ringing, there is nothing new to judge.
  const fresh = heard === 'clear' && reading !== null;
  if (t < m.cheerUntil && (!fresh || progress.done.includes(reading.index))) return memory;

  if (fresh) {
    const { index, cents, state, soundsLike } = reading;
    if (soundsLike !== null)
      return say(
        { kind: 'other', mood: 'adjust', way: null, title: `That sounds like the ${names[soundsLike]} string`, detail: `We are on the ${names[index]} string. ${verb} that one, or tap the ${names[soundsLike]} string to tune it.` },
        { trail: [], movement: null },
      );
    const trail = [...m.trail.filter((r) => r.index === index && t - r.t < 8000), { t, index, cents }].slice(-60);
    const moved = movementOf(trail, t);
    const movement = moved ? { kind: moved, until: t + 1200 } : m.movement && t < m.movement.until ? m.movement : null;
    if (state === 'in') {
      const already = progress.done.includes(index);
      return say(
        already
          ? { kind: 'good', mood: 'good', way: null, title: `The ${names[index]} string is in tune`, detail: next === undefined ? 'Every string is done.' : `Next: the ${names[next]} string.` }
          : { kind: 'hold', mood: 'good', way: null, title: 'Spot on. Hold it there', detail: 'Let it ring for a moment.' },
        { trail, movement: null },
      );
    }
    return say(adjust(cents, family, movement), { trail, movement });
  }

  // A note fading away passes through faint and muddy: that is not a problem to report.
  const starved = lastClear === null || t - lastClear >= 4000;
  if (starved && quietSince !== null && t - quietSince >= 1000)
    return say({ kind: 'quiet', mood: 'wait', way: null, title: 'I can only just hear you', detail: `${verb} a bit harder, or move the device closer.` });
  if (starved && unclearSince !== null && t - unclearSince >= 1200)
    return say({ kind: 'unclear', mood: 'wait', way: null, title: 'Let one string ring on its own', detail: 'I hear sound but no clear note. A quieter room helps.' });
  if (reading && lastClear !== null) {
    if (t - lastClear < 1500) return memory;
    // A string that is finished needs no second pluck: name the next one.
    if (reading.state === 'in' && progress.done.includes(reading.index))
      return say(
        next === undefined
          ? { kind: 'start', mood: 'good', way: null, title: 'All in tune. Lovely work!', detail: 'Go round once more: tuning one string can move another.' }
          : { kind: 'start', mood: 'wait', way: null, title: `${verb} the ${names[next]} string`, detail: `The ${names[reading.index]} string is done.` },
      );
    return say({ kind: 'again', mood: 'wait', way: null, title: `${verb} it again`, detail: reading.state === 'in' ? 'It was in tune: let it ring a little longer.' : `Last time it was ${offBy(reading.cents)}.` });
  }
  if (t < m.cheerUntil) return memory;
  const which = progress.picked ?? null;
  return say({
    kind: 'start',
    mood: 'wait',
    way: null,
    title: which === null ? `${verb} any string` : `${verb} the ${names[which]} string`,
    detail: which === null ? 'I will work out which one it is.' : 'I am listening.',
  });
}
