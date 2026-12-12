import { CHORD_QUALITIES, chordOnPc, type Chord } from '../theory/chords';
import { getTuning } from '../theory/instruments';
import {
  intervalBetween,
  mod12,
  noteFromPc,
  noteLabel,
  parseInterval,
  spell,
  type AccidentalPreference,
  type Note,
} from '../theory/notes';
import { SCALE_BY_ID, buildScale, diatonicChords, scaleOnPc } from '../theory/scales';

/**
 * Practice questions built and graded by the theory engine. The model chooses
 * the topic and level; it never writes questions or answers, so a quiz cannot
 * contain a theory mistake.
 */

export const QUIZ_TOPICS = ['neck_notes', 'find_on_string', 'intervals', 'chord_spelling', 'scale_degrees', 'key_chords', 'ear_intervals', 'ear_chords', 'mixed'] as const;
export type QuizTopic = (typeof QUIZ_TOPICS)[number];
export type QuizLevel = 'easy' | 'medium' | 'hard';
type Kind = Exclude<QuizTopic, 'mixed'>;

export interface QuizItem {
  id: string;
  kind: Kind;
  /** Stable id of the skill this question exercises, for the mastery model. */
  skill: string;
  skillLabel: string;
  prompt: string;
  options: string[];
  answer: string;
  /** Shown after answering, right or wrong. */
  explain: string;
  /** Ear training: what to play (MIDI notes) and how. The question is answered by listening. */
  audio?: { midis: number[]; style: 'up' | 'down' | 'together' | 'chord' };
}

export interface Quiz {
  id: string;
  topic: QuizTopic;
  level: QuizLevel;
  items: QuizItem[];
}

export interface QuizOptions {
  topic: QuizTopic;
  count?: number;
  level?: QuizLevel;
  instrument?: string;
  tuning?: string;
  accidentals?: AccidentalPreference;
  /** Anchor chord, scale and key questions on this pitch class. */
  rootPc?: number;
  /** Ask neck questions only on these strings, numbered as players count them (1 = the highest). */
  strings?: number[];
  /** Ask neck questions no higher than this fret. */
  maxFret?: number;
  rng?: () => number;
}

const NATURAL_PCS = [0, 2, 4, 5, 7, 9, 11];

/** Intervals by ear are named by size, so a tritone has one name. */
export const EAR_INTERVALS: Record<number, { name: string; short: string }> = {
  1: { name: 'minor 2nd', short: 'm2' }, 2: { name: 'major 2nd', short: 'M2' }, 3: { name: 'minor 3rd', short: 'm3' },
  4: { name: 'major 3rd', short: 'M3' }, 5: { name: 'perfect 4th', short: 'P4' }, 6: { name: 'tritone', short: 'TT' },
  7: { name: 'perfect 5th', short: 'P5' }, 8: { name: 'minor 6th', short: 'm6' }, 9: { name: 'major 6th', short: 'M6' },
  10: { name: 'minor 7th', short: 'm7' }, 11: { name: 'major 7th', short: 'M7' }, 12: { name: 'octave', short: 'P8' },
};

const EAR: Record<QuizLevel, { semis: number[]; styles: Array<'up' | 'down' | 'together'>; chords: string[] }> = {
  easy: { semis: [3, 4, 5, 7, 12], styles: ['up'], chords: ['maj', 'm', '7'] },
  medium: { semis: [2, 3, 4, 5, 7, 8, 9, 10, 12], styles: ['up', 'down'], chords: ['maj', 'm', '7', 'maj7', 'm7', 'dim'] },
  hard: { semis: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], styles: ['up', 'down', 'together'], chords: ['maj7', 'm7', '7', 'm7b5', 'dim7', 'aug', 'sus4', 'm6'] },
};

/** What to listen for in each chord quality: the usual first descriptions teachers give. */
const CHORD_SOUND: Record<string, string> = {
  maj: 'bright and settled', m: 'darker and sadder than major', '7': 'bluesy, with a pull to move on', maj7: 'soft and dreamy, with a close rub at the top',
  m7: 'mellow and smooth', dim: 'tense and unstable', m7b5: 'dark and unsettled, but softer than diminished', dim7: 'very tense, every note the same distance apart',
  aug: 'eerie and rising, with no settled fifth', sus4: 'open and unresolved, wanting to fall to major', m6: 'bittersweet, a little jazzy',
};
const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];

const LEVELS: Record<QuizLevel, { maxFret: number; chords: string[]; scales: string[]; intervals: string[]; naturalOnly: boolean }> = {
  easy: {
    maxFret: 7,
    chords: ['maj', 'm', '7'],
    scales: ['major', 'minor'],
    intervals: ['2', '3', '4', '5', '6', 'b3', 'b7'],
    naturalOnly: true,
  },
  medium: {
    maxFret: 12,
    chords: ['maj', 'm', '7', 'maj7', 'm7', 'sus4', 'dim'],
    scales: ['major', 'minor', 'dorian', 'mixolydian'],
    intervals: ['2', '3', '4', '5', '6', '7', 'b3', 'b6', 'b7'],
    naturalOnly: false,
  },
  hard: {
    maxFret: 17,
    chords: ['maj7', 'm7', '7', 'm7b5', 'dim7', '6', 'add9', 'mMaj7', 'aug', '9'],
    scales: ['dorian', 'phrygian', 'lydian', 'mixolydian', 'minor', 'major'],
    intervals: ['b2', '2', 'b3', '3', '4', '#4', 'b5', '5', 'b6', '6', 'b7', '7'],
    naturalOnly: false,
  },
};

/** Small seeded generator so tests (and a replayed quiz) are reproducible. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
function shuffle<T>(rng: () => number, xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The answer plus up to three distinct wrong options, shuffled. */
function withOptions(rng: () => number, answer: string, wrong: string[]): string[] {
  const uniq = [...new Set(wrong.filter((w) => w !== answer))];
  return shuffle(rng, [answer, ...shuffle(rng, uniq).slice(0, 3)]);
}

export function generateQuiz(opts: QuizOptions): Quiz {
  const rng = opts.rng ?? Math.random;
  const level = opts.level ?? 'medium';
  const count = Math.max(1, Math.min(8, opts.count ?? 5));
  const cfg = LEVELS[level];
  const pref = opts.accidentals ?? 'flats';
  const tuning = getTuning(opts.instrument ?? 'guitar', opts.tuning ?? 'standard');
  const kinds: Kind[] = opts.topic === 'mixed' ? ['neck_notes', 'intervals', 'chord_spelling', 'scale_degrees', 'key_chords', 'find_on_string'] : [opts.topic];

  const rootPc = () => (opts.rootPc != null ? mod12(opts.rootPc) : pick(rng, cfg.naturalOnly ? NATURAL_PCS : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));
  const label = (pcv: number) => noteLabel(noteFromPc(pcv, pref));
  const stringName = (i: number) => `string ${tuning.strings.length - i} (${label(mod12(tuning.strings[i]))})`;
  // The strings and frets a lesson step teaches, when it names them; otherwise the whole neck for the level.
  const N = tuning.strings.length;
  const allowed = (opts.strings ?? []).filter((n) => Number.isInteger(n) && n >= 1 && n <= N).map((n) => N - n);
  const pickString = () => (allowed.length ? pick(rng, allowed) : Math.floor(rng() * N));
  const topFret = opts.maxFret != null && opts.maxFret >= 1 ? Math.min(cfg.maxFret, Math.floor(opts.maxFret)) : cfg.maxFret;

  const build: Record<Kind, () => Omit<QuizItem, 'id' | 'kind'>> = {
    neck_notes() {
      const s = pickString();
      const fret = 1 + Math.floor(rng() * topFret);
      const ans = mod12(tuning.strings[s] + fret);
      const answer = label(ans);
      return {
        skill: `neck:s${tuning.strings.length - s}`,
        skillLabel: `Notes on ${stringName(s)}`,
        prompt: `Which note is on ${stringName(s)} at fret ${fret}?`,
        options: withOptions(rng, answer, [1, 2, -1, -2, 3, -3, 5, 7].map((d) => label(mod12(ans + d)))),
        answer,
        explain: `The open string is ${label(mod12(tuning.strings[s]))} and each fret adds a semitone, so fret ${fret} is ${answer}.`,
      };
    },

    find_on_string() {
      const s = pickString();
      const open = mod12(tuning.strings[s]);
      // Within a step's frets, the note is chosen from those frets; otherwise any note, at its lowest fret.
      const scoped = opts.maxFret != null && opts.maxFret >= 1 && opts.maxFret < 11;
      const target = scoped ? mod12(open + Math.floor(rng() * (topFret + 1))) : rootPc();
      const fret = mod12(target - open);
      const answer = String(fret);
      const wrong = [fret + 1, fret - 1, fret + 2, fret - 2, fret + 5, fret + 7].map((f) => mod12(f)).map(String);
      return {
        skill: `neck:s${tuning.strings.length - s}`,
        skillLabel: `Notes on ${stringName(s)}`,
        prompt: `Where is ${label(target)} on ${stringName(s)}? (lowest fret)`,
        options: withOptions(rng, answer, wrong),
        answer,
        explain: `From the open ${label(open)} string, ${label(target)} is ${fret} semitone${fret === 1 ? '' : 's'} up, so fret ${fret}.`,
      };
    },

    intervals() {
      const token = pick(rng, cfg.intervals);
      const from = noteFromPc(rootPc(), pref);
      const to = spell(from, parseInterval(token));
      const iv = intervalBetween(from, to);
      const pool = [...new Set(cfg.intervals.map((t) => intervalBetween(from, spell(from, parseInterval(t))).name))];
      return {
        skill: `interval:${iv.short}`,
        skillLabel: `Interval: ${iv.name}`,
        prompt: `What is the interval from ${noteLabel(from)} up to ${noteLabel(to)}?`,
        options: withOptions(rng, iv.name, pool),
        answer: iv.name,
        explain: `${noteLabel(from)} to ${noteLabel(to)} spans ${iv.semitones} semitones across ${parseInterval(token).degree} letter names, which is a ${iv.name}.`,
      };
    },

    chord_spelling() {
      const qid = pick(rng, cfg.chords);
      const quality = CHORD_QUALITIES.find((q) => q.id === qid)!;
      const chord = chordOnPc(rootPc(), quality, pref);
      const spellOf = (c: Chord) => c.tones.map((t) => t.label).join(' · ');
      const answer = spellOf(chord);
      // Wrong options: same root with other qualities of the same size, then one-note slips.
      const sameSize = CHORD_QUALITIES.filter((q) => q.id !== qid && q.formula.length === quality.formula.length && cfg.chords.includes(q.id)).map((q) => spellOf(chordOnPc(chord.tones[0].pc, q, pref)));
      const slips = chord.tones.slice(1).flatMap((_, i) =>
        [1, -1].map((d) => chord.tones.map((t, j) => (j === i + 1 ? label(mod12(t.pc + d)) : t.label)).join(' · ')),
      );
      return {
        skill: `chord:${qid}`,
        skillLabel: `Spelling ${quality.name} chords`,
        prompt: `Which notes spell ${chord.label}?`,
        options: withOptions(rng, answer, [...sameSize, ...slips]),
        answer,
        explain: `${chord.label} is a ${chord.name.replace(/^\S+\s/, '')}: ${chord.tones.map((t) => `${t.label} (${t.interval})`).join(', ')}.`,
      };
    },

    scale_degrees() {
      const type = SCALE_BY_ID.get(pick(rng, cfg.scales))!;
      const scale = scaleOnPc(rootPc(), type, pref);
      const n = 2 + Math.floor(rng() * (scale.degrees.length - 1));
      const answer = scale.degrees[n - 1].label;
      const wrong = scale.degrees.filter((_, i) => i !== n - 1).map((d) => d.label);
      return {
        skill: `scale:${type.id}`,
        skillLabel: `Notes of ${type.name}`,
        prompt: `What is the ${ORDINAL[n] ?? `${n}th`} note of ${scale.label}?`,
        options: withOptions(rng, answer, wrong),
        answer,
        explain: `${scale.label}: ${scale.degrees.map((d) => d.label).join(' ')}. The ${ORDINAL[n] ?? `${n}th`} is ${answer}.`,
      };
    },

    ear_intervals() {
      const ear = EAR[level];
      const semis = pick(rng, ear.semis);
      const style = pick(rng, ear.styles);
      const low = 48 + Math.floor(rng() * 12);
      const iv = EAR_INTERVALS[semis];
      const how = style === 'up' ? 'going up' : style === 'down' ? 'going down' : 'played together';
      const an = /^[aeiou]/i.test(iv.name) ? 'an' : 'a';
      return {
        skill: `ear-interval:${iv.short}`,
        skillLabel: `Hearing ${an} ${iv.name}`,
        prompt: `Listen: which interval is this (${how})?`,
        options: withOptions(rng, iv.name, ear.semis.filter((x) => x !== semis).sort((a, b) => Math.abs(a - semis) - Math.abs(b - semis)).slice(0, 5).map((x) => EAR_INTERVALS[x].name)),
        answer: iv.name,
        explain: `The notes were ${label(mod12(low))} and ${label(mod12(low + semis))}, ${semis} semitone${semis === 1 ? '' : 's'} apart: ${an} ${iv.name}. ${style === 'down' ? 'Sing the higher note, then slide down to the lower one' : 'Sing the lower note, then slide up to the higher one'} to feel the distance.`,
        audio: { midis: style === 'down' ? [low + semis, low] : [low, low + semis], style: style === 'together' ? 'together' : 'up' },
      };
    },

    ear_chords() {
      const ear = EAR[level];
      const qid = pick(rng, ear.chords);
      const quality = CHORD_QUALITIES.find((q) => q.id === qid)!;
      const low = 48 + Math.floor(rng() * 8);
      const midis = quality.formula.map((t) => low + parseInterval(t).semitones);
      const others = ear.chords.filter((c) => c !== qid).map((c) => CHORD_QUALITIES.find((q) => q.id === c)!.name);
      const chord = chordOnPc(mod12(low), quality, pref);
      return {
        skill: `ear-chord:${qid}`,
        skillLabel: `Hearing ${quality.name} chords`,
        prompt: 'Listen: what kind of chord is this?',
        options: withOptions(rng, quality.name, others),
        answer: quality.name,
        explain: `It was ${chord.label} (${chord.tones.map((t) => t.interval).join(' ')}). A ${quality.name} chord sounds ${CHORD_SOUND[qid] ?? 'distinctive'}.`,
        audio: { midis, style: 'chord' },
      };
    },

    key_chords() {
      const type = SCALE_BY_ID.get(pick(rng, ['major', 'minor']))!;
      const scale = scaleOnPc(rootPc(), type, pref);
      const chords = diatonicChords(scale, level === 'hard' ? 4 : 3);
      const d = pick(rng, chords.slice(1));
      const answer = d.chord.label;
      return {
        skill: `key:${type.id}`,
        skillLabel: `Chords in ${type.id === 'major' ? 'major' : 'minor'} keys`,
        prompt: `Which chord is the ${d.roman} in ${scale.label}?`,
        options: withOptions(rng, answer, chords.filter((c) => c !== d).map((c) => c.chord.label)),
        answer,
        explain: `Stacking thirds on the ${ORDINAL[d.degree]} note ${scale.degrees[d.degree - 1].label} gives ${answer}, the ${d.roman} (${d.function}).`,
      };
    },
  };

  const items: QuizItem[] = [];
  const seen = new Set<string>();
  for (let i = 0, guard = 0; items.length < count && guard < count * 12; guard++) {
    const kind = kinds[i % kinds.length];
    const item = build[kind]();
    const key = item.audio ? `${item.prompt}:${item.audio.midis.join(',')}` : item.prompt;
    if (seen.has(key) || item.options.length < 3) continue;
    seen.add(key);
    items.push({ id: `q${items.length + 1}`, kind, ...item });
    i++;
  }
  return { id: `quiz-${Math.floor(rng() * 1e9).toString(36)}`, topic: opts.topic, level, items };
}

export type { Note };
