import { INSTRUMENT_BY_ID, getTuning, splitTuning } from '../theory/instruments';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from '../theory/notes';
import { isDue, type MasteryData } from '../progress/mastery';

/**
 * The find-the-note game: a note is named, the player finds it. On strings each question names one
 * string, so there is a single place to learn; on the piano any key of that name is right.
 * Every question is a skill of its own, so one that was missed comes back sooner.
 */
export interface NoteQuestion {
  pc: number;
  /** The string to look on, or null on the piano. */
  string: number | null;
  skill: string;
  label: string;
}
/** The first twelve frets hold every note once per string; a bowed beginner's hand reaches the first seven. */
export const reachOf = (instrument: string, frets: number) => Math.min(frets || 12, INSTRUMENT_BY_ID.get(instrument as never)?.family === 'bowed' ? 7 : 11);

export interface GameOptions {
  instrument: string;
  tuning: string;
  frets: number;
  accidentals: AccidentalPreference;
  /** Leave out sharps and flats. */
  naturals: boolean;
}
const NATURAL = new Set([0, 2, 4, 5, 7, 9, 11]);

export function noteQuestions(o: GameOptions): NoteQuestion[] {
  const inst = INSTRUMENT_BY_ID.get(o.instrument as never);
  const name = (p: number) => noteLabel(noteFromPc(p, o.accidentals));
  const pcs = Array.from({ length: 12 }, (_, p) => p).filter((p) => !o.naturals || NATURAL.has(p));
  if (!inst || inst.family === 'keyboard') return pcs.map((p) => ({ pc: p, string: null, skill: `find:piano:${p}`, label: `Find ${name(p)} on the piano` }));
  const strings = getTuning(o.instrument, o.tuning).strings;
  const reach = reachOf(o.instrument, o.frets);
  const { base, capo } = splitTuning(o.tuning);
  // The same place under another tuning is another thing to know.
  const where = base === inst.tunings[0].id && !capo ? '' : `:${o.tuning}`;
  return strings.flatMap((open, s) =>
    pcs
      .filter((p) => p !== mod12(open) && mod12(p - open) <= reach) // the question names the open string, so that note would give itself away
      .map((p) => ({ pc: p, string: s, skill: `find:${o.instrument}${where}:${s}:${p}`, label: `Find ${name(p)} on string ${strings.length - s} (${inst.name.toLowerCase()})` })),
  );
}

/** Picks the next question: ones due again or missed lately come up more, and never the same twice running. */
export function nextQuestion(all: NoteQuestion[], m: MasteryData, last: string | null, rnd: () => number = Math.random, now = Date.now()): NoteQuestion {
  const pool = all.length > 1 ? all.filter((q) => q.skill !== last) : all;
  const weight = (q: NoteQuestion) => {
    const s = m.skills[q.skill];
    if (!s) return 2;
    return (isDue(s, now) ? 5 : 1) + (s.streak === 0 ? 3 : 0);
  };
  let at = rnd() * pool.reduce((a, q) => a + weight(q), 0);
  for (const q of pool) if ((at -= weight(q)) < 0) return q;
  return pool[pool.length - 1];
}

export const rightNote = (q: NoteQuestion, midi: number, string: number | null) => mod12(midi) === q.pc && (q.string === null || q.string === string);

/** Where the answer is: the fret on its string, or null on the piano. */
export function answerFret(q: NoteQuestion, o: GameOptions): number | null {
  if (q.string === null) return null;
  return mod12(q.pc - getTuning(o.instrument, o.tuning).strings[q.string]);
}
