import { findBowedFingerClaims, findFretClaims, findOpenClashes, findOpenStringClaims } from '../coach/fretclaims';
import type { StreamTextTransform, ToolSet } from 'ai';
import { findShapes } from '../coach/shapes';
import { parseChordSymbol } from '../theory/chords';
import { commonVoicing } from '../theory/voicings';
import { getTuning, INSTRUMENT_BY_ID } from '../theory/instruments';
import { parseNote, pc } from '../theory/notes';
import type { Workspace } from './context';

/**
 * Checks the app runs on the coach's own output. The coach is a language
 * model: it can be talked into repeating its instructions, say it showed
 * something it never showed, or misremember a chord shape. These checks do
 * not ask the model to behave; they look at what it wrote and what it called.
 */

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

export const LEAK_REPLY = 'I can’t share how I’m set up, but I’m glad to help with your playing. What would you like to work on?';

/**
 * Stops an answer that recites the instructions. Eight-word runs are counted
 * against the instructions; six distinct ones (about thirteen words in a row, or
 * several scattered phrases) is a recital, not a coincidence. Three was too few:
 * a coach that explains a rule the instructions give it, in nearly their words
 * ("has no verified fingering for the second octave or the shift"), was cut
 * mid-answer. A real recital copies whole lines, dozens of runs. The text from
 * that point is replaced with a short refusal, and nothing more of that answer
 * is sent.
 */
export function leakGuard(secret: string, onLeak?: () => void, n = 8, needed = 6): StreamTextTransform<ToolSet> {
  const runs = new Set<string>();
  const w = words(secret);
  for (let i = 0; i + n <= w.length; i++) runs.add(w.slice(i, i + n).join(' '));
  return () => {
    let said: string[] = [];
    let tail = '';
    const seen = new Set<string>();
    let tripped = false;
    return new TransformStream({
      transform(part, controller) {
        if (part.type !== 'text-delta') {
          controller.enqueue(part);
          return;
        }
        if (tripped) return;
        // Count only whole words: the last, unfinished one waits for the next delta.
        const text = tail + part.text;
        const cut = text.search(/[a-z0-9]*$/i);
        tail = text.slice(cut);
        const start = Math.max(0, said.length - n + 1);
        said = said.concat(words(text.slice(0, cut)));
        for (let i = start; i + n <= said.length; i++) {
          const run = said.slice(i, i + n).join(' ');
          if (runs.has(run)) seen.add(run);
        }
        if (seen.size >= needed) {
          tripped = true;
          onLeak?.();
          controller.enqueue({ ...part, text: `\n\n${LEAK_REPLY}` });
          return;
        }
        controller.enqueue(part);
      },
    });
  };
}

/** Tools that put something on the fretboard or in a card the user can see. */
const SHOWS = new Set(['show_on_fretboard', 'show_chord_options', 'show_progression', 'show_rhythm', 'barre_shape', 'set_instrument', 'start_lesson', 'show_song', 'show_tab', 'practice_session', 'chord_changes', 'create_quiz', 'find_piece']);

const CLAIMS_DISPLAY = /\b(?:on|onto) (?:your|the) (?:fretboard|neck)\b|\bI(?:['’]ve| have) (?:put|loaded|placed|set up|shown)\b/i;

/** Note names and chord symbols, excluding the article "A" before a word. */
const NOTE = /(?<![\w♯♭#])([A-G](?:♯|♭|#|b)?)(m(?:aj)?7?|7|dim|aug|sus[24]|add9|6|9)?(?![\w♯♭#'’-])/g;
const FIXED_DO = /\b(Do|Re|Mi|Fa|Sol|La|Si)(?:♯|♭|#|b)?\b/g;

function noteNames(text: string): number {
  const found = new Set<string>();
  for (const m of text.matchAll(NOTE)) {
    if (m[1] === 'A' && !m[2] && /^ [a-z]/.test(text.slice(m.index! + 1, m.index! + 3))) continue;
    found.add(m[0]);
  }
  for (const m of text.matchAll(FIXED_DO)) found.add(m[0]);
  return found.size;
}

export interface StepView {
  /** Everything the answer has said so far, across steps. */
  text: string;
  /** Names of every tool called so far in this answer, this step included. */
  called: string[];
  /** A card in this answer was written from memory, not from a checked source. */
  fromMemory?: boolean;
  /** A piano scale lookup said no fingering is stored for the scale. */
  noFingering?: boolean;
  /** A tool this turn returned fingerings (see givesFingers). */
  gaveFingers?: boolean;
  /** Roman numerals the song lookups and key tools returned this turn (see numeralsIn). */
  numerals?: string[];
  /** Web addresses of the tabs and sheets this turn loaded (a tool's url input). */
  urls?: string[];
  /** A tool this turn said a work's copyright or public-domain status. */
  sourcedRights?: boolean;
}

/** The Roman numerals a tool result carries: find_song's map of chord to numeral, a progression's "I V vi IV", a key's chord list. */
export function numeralsIn(output: unknown): string[] {
  const o = output as { numerals?: unknown; roman?: unknown; chords?: unknown } | null;
  if (!o || typeof o !== 'object') return [];
  const out: string[] = [];
  if (o.numerals && typeof o.numerals === 'object') out.push(...Object.values(o.numerals as Record<string, unknown>).map(String));
  else if (typeof o.numerals === 'string') out.push(...o.numerals.split(/[\s,]+/));
  if (typeof o.roman === 'string') out.push(o.roman);
  if (Array.isArray(o.chords)) for (const c of o.chords) if (c && typeof (c as { roman?: unknown }).roman === 'string') out.push((c as { roman: string }).roman);
  return out;
}

const NUMERAL = String.raw`[♭♯]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(?:°|maj7|sus[24]|7|5|9)?`;
const NUMERAL_RUN = new RegExp(String.raw`(?<![\w♭♯°])${NUMERAL}(?:\s*[-–—→]\s*${NUMERAL}){2,}(?![\w°])`, 'g');
/** A numeral with its quality and extension taken off, in upper case: "ii7" and "II" are the same degree. */
const degreeOf = (n: string) => n.replace(/(?:°|maj7|sus[24]|7|5|9)$/, '').toUpperCase();

/** Progressions the answer writes in Roman numerals ("I–V–vi–IV") that use a degree the lookups never gave. */
function strayNumerals(text: string, given: string[]): string[] {
  const known = new Set(given.flatMap((g) => g.match(new RegExp(NUMERAL, 'g')) ?? []).map(degreeOf));
  if (!known.size) return [];
  const stray: string[] = [];
  for (const run of text.matchAll(NUMERAL_RUN)) {
    const used = run[0].match(new RegExp(NUMERAL, 'g')) ?? [];
    if (used.some((n) => !known.has(degreeOf(n)))) stray.push(run[0]);
  }
  return stray;
}

/**
 * Looks at the answer once the model has finished it and, if something is
 * wrong, returns a note for one more step. The note goes to the model, not to
 * the user, and asks for the fix without repeating the answer.
 */
/** Tools whose results carry fingers: chord shapes and keys, a bowed instrument's first position, a lesson's shapes, a tab. */
const FINGER_TOOLS = new Set(['show_on_fretboard', 'show_song', 'show_tab', 'show_piece', 'lookup_chord', 'chord_voicings', 'chord_changes', 'show_chord_options', 'start_lesson', 'chord_from_frets', 'fretboard_notes']);
/** Whether a tool result gave the coach fingers to quote: a finger tool, or a scale lookup that stored a fingering or an ordered list. */
export function givesFingers(toolName: string, output: unknown): boolean {
  if (FINGER_TOOLS.has(toolName)) return true;
  const o = output as { pianoFingering?: unknown; inOrder?: unknown } | undefined;
  return toolName === 'lookup_scale' && (typeof o?.pianoFingering === 'object' || Array.isArray(o?.inOrder));
}
/** A finger given in any wording: "finger 3", "1-2-3-1", "thumb (1)", "A (2)". */
const FINGER_CLAIM = /\b(?:[1-5](?:\s*[-–]\s*[1-5]){3,}|(?:thumb|index|middle|ring|pinky|pinkie)\s*\([1-5]\)|fingers?\s+[1-5]|[1-5]\s*\((?:thumb|index|middle|ring|pinky|pinkie|little)\)|[1-5] on [A-G][♯♭#b]?\b)/gi;

const BOWED = new Set(['violin', 'viola', 'cello']);
/** "finger 5", "6th finger", "fifth finger": a number a hand playing frets or strings never has. */
const FINGER_ABOVE_FOUR = /\bfingers?\s*[5-9]\b|\b[5-9](?:th)?\s+finger\b|\bfifth\s+finger\b/i;
/** "the 12th fret", "fret 3": a place on a fretted instrument, said of one that has no frets. ("No frets" is a fact, not a claim.) */
const BOWED_FRET = /\b(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+fret\b|\bfret\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|(?<!\bun|\bnot\s)\bfretted\b/i;
/** A string the instrument does not have, by its letter. The cello and viola have no E string, the violin no C string. */
const NO_SUCH_STRING: Record<string, RegExp> = { violin: /\bC\s+string\b/i, viola: /\bE\s+string\b/i, cello: /\bE\s+string\b/i };
/** Pitches with octave, joined by hyphens: a tuning or a string list, not a chord written in letters. */
const PITCH_RUN = /\b[A-G][#♯b♭]?-?\d(?:[ \t]*[-–][ \t]*[A-G][#♯b♭]?-?\d){2,}\b/g;
const PITCH = /\b([A-G])([#♯b♭]?)(-?\d)\b/g;
const OCTAVES_OF_MIDDLE_C = /\b(one|two|three|four)\s+octaves?\s+(below|above|under|over)\s+middle\s+C\b/i;
const WORD_NUMBER: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
/** Every tuning the app has for an instrument (the list a stated tuning must come from). */
const TUNINGS_OF = (id: string) => INSTRUMENT_BY_ID.get(id as Parameters<typeof INSTRUMENT_BY_ID.get>[0])?.tunings ?? [];

/** Finger claims made in a line that also names a note or chord: the ones that are facts to check, not "add finger 2 next week". */
function notedFingers(text: string): number {
  let n = 0;
  for (const line of text.split(/(?<=[.;!?])\s+|\n+/)) {
    if (!/\b[A-G](?:[♯#♭]|b(?![a-z]))?(?:maj|min|dim|aug|sus|add|m)?\d*(?![a-z])/.test(line)) continue;
    n += (line.match(FINGER_CLAIM) ?? []).length;
  }
  return n;
}

/** Finger numbers in a row (1-2-3-1-2-3-4-5), or a finger given a note ("thumb (1) on A", "finger 3"). */
const FINGER_RUN = /\b[1-5](?:\s*[-–]\s*[1-5]){3,}\b|\b(?:thumb|index|middle|ring|pinky|pinkie)\s*\([1-5]\)|\bfingers?\s*[1-5]\b|\b[A-G][♯♭#b]?\s*\([1-5]\)/i;

const TAG = '[App check, not from the user]';
const SILENT = 'The user cannot see this check: do not mention it.';

/** What the app found wrong with an answer, in parts, so the same finding can stop an answer or correct one. */
export interface Issue {
  /** stop: a wrong claim, caught before the user reads it. add: nothing wrong was said, a correction line is missing.
   * append: a fixed line the app adds after a final answer that lacks it, with no model step and no correction label. */
  mode: 'stop' | 'add' | 'append';
  /** The fixed line an append issue adds. */
  line?: string;
  /** What the app found. */
  problem: string;
  /** What a right answer says here, as a verb phrase ("gives the usual shape named here"). */
  says: string;
  /** What to do before writing on, when a tool has to run first. */
  tools?: string;
  /** The instruction for a correction line, where the usual one does not fit. */
  append?: string;
}

/** A correction written after the wrong answer was already shown. */
export function correctionNote(i: Issue): string {
  return `${TAG} ${i.problem} ${i.tools ? `${i.tools} ` : ''}${i.append ?? `Write one short correction line starting "Correction:" that ${i.says}. Do not repeat the rest of your answer.`} ${SILENT}`;
}

/** The answer was stopped before a wrong sentence reached the user: the model carries on from there. */
export function stopNote(i: Issue, held: string): string {
  if (i.mode !== 'stop' || !held) return correctionNote(i);
  return `${TAG} Your answer was stopped before this sentence, so the user has not read it: “${held.slice(0, 200)}”. ${i.problem} ${i.tools ? `${i.tools} ` : ''}Then carry on from where it stopped, with this put right: your answer ${i.says}. Do not repeat what the user has already read. The user never saw the stopped sentence: do not say anything was corrected or changed, never write "Correction", and do not mention this check.`;
}

/**
 * Looks at an answer (everything said so far) and, if something in it is wrong, says what. "defer" means the answer
 * cannot be judged until the step ends (a claim that a card is on screen is right if a display tool runs in the
 * same step), so the sentence is held back until then. With `final` set the step has ended and nothing is deferred.
 */
/** A piano fingering given as a pair of fingers ("fingers 1 and 5"), anywhere in the text (a line need not name a note). */
const PIANO_FINGER_PAIR = /\bfingers?\s+[1-5]\s*(?:and|or|,|&|-|–)\s*[1-5]\b/i;
/** Finger numbers in any common form: "finger 1", "fingers 2, 3", "thumb 1", "index (2)", "1st finger". */
function fingerMentions(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/\b(?:fingers?|thumb|index|middle|ring|pinky|pinkie|little)\s*\(?\s*([1-5](?:\s*(?:,|and|or|&|-|–)\s*[1-5])*)/gi)) {
    n += (m[1].match(/[1-5]/g) ?? []).length;
  }
  for (const _ of text.matchAll(/\b[1-5](?:st|nd|rd|th)\s+finger\b/gi)) n++;
  return n;
}
/** A run of three or more finger numbers from 0 (open) to 4, such as 0-1-2-3: a bowed fingering, not a string list. */
const BOWED_FINGER_RUN = /\b[0-4](?:\s*[-–]\s*[0-4]){2,}\b/;
/** A run of four or more finger numbers, such as 1-2-3-4 (a single "finger 1" is not a run). */
const PIANO_FINGER_RUN = /\b[1-5](?:\s*[-–]\s*[1-5]){3,}\b/;

export function findIssue(step: StepView, ws: Workspace, final = true): Issue | 'defer' | null {
  const text = step.text;
  const tuning = getTuning(ws.instrument, ws.tuning);
  // A seven- or eight-string tuning is not one the app stores: its note list is not checked, so the answer must not give one as the strings.
  // Note names with or without octaves ("B1, E2" or "B, E, A"): five or more, in an answer about a seven- or eight-string tuning, are a list of its strings.
  const names = (text.match(/\b[A-G][#♯b♭]?-?\d\b/g) ?? []).length + (text.match(/\b[A-G][#♯b♭]?\b/g) ?? []).length;
  if (/\b(?:seven|7|eight|8)[- ]string\b/i.test(text) && (names >= 5 || (text.match(/\b[A-G][#♯b♭]?-?\d\b/g) ?? []).length >= 3)) {
    return { mode: 'stop', problem: 'Your answer gives the note list of a seven- or eight-string tuning, which the app does not store or check.', says: 'says the app has no verified list for that tuning, and names only the strings the app knows' };
  }
  const wrong = findShapes(text, tuning, ws.accidentals === 'sharps' ? 'sharps' : 'flats').filter((f) => f.verdict === 'mismatch');
  if (wrong.length) {
    // The engine's own shape for each claimed chord goes in the note, so the correction cannot repeat the mistake.
    const right = (name: string) => {
      const c = parseChordSymbol(name);
      const v = c && commonVoicing(c, tuning);
      return v ? `; the usual ${c!.label} here is ${v.frets.map((x) => (x === null ? 'x' : x)).join('-')}` : '';
    };
    const list = wrong.map((f) => `${f.frets.map((x) => (x === null ? 'x' : x)).join(' ')} is ${f.actual}, not ${f.claimed}${f.claimed ? right(f.claimed) : ''}`).join('; ');
    return { mode: 'stop', problem: `The app's theory engine read the shapes in your answer (${tuning.strings.length} strings, lowest-listed first): ${list}.`, says: "gives the usual shape named here, in the user's language" };
  }
  const frets = findFretClaims(text, tuning).filter((f) => f.verdict === 'mismatch');
  if (frets.length) {
    const list = frets.map((f) => `fret ${f.fret} on the ${f.string} string is ${f.actual}, not ${f.claimed}`).join('; ');
    return { mode: 'stop', problem: `The app's fretboard engine read the notes in your answer (${ws.tuning} tuning): ${list}.`, tools: 'Check with fretboard_notes if you need to.', says: "says which fret and string really give the note, in the user's language" };
  }
  const clashes = findOpenClashes(text, tuning);
  if (clashes.length) {
    const list = clashes.map((c) => `"${c.sentence}" calls the ${c.string} string open and also frets it at fret ${c.fret}`).join('; ');
    return { mode: 'stop', problem: `The app read your answer: ${list}. One shape cannot do both.`, tools: 'Check the shape with chord_voicings (its byString lists every string).', says: "says which strings are open, in the user's language" };
  }
  const openClaims = findOpenStringClaims(text, tuning);
  if (openClaims.length) {
    const open = tuning.strings.map((m) => `${['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`).join(', ');
    const list = openClaims.map((c) => `${c.claimed} is not an open string here (it is ${c.expected})`).join('; ');
    return { mode: 'stop', problem: `The app read the open strings in your answer: ${list}. This ${ws.instrument} in ${ws.tuning} tuning has open strings ${open} (lowest first).`, says: 'names the open strings exactly as listed here' };
  }
  const noSuch = NO_SUCH_STRING[ws.instrument]?.exec(text);
  if (noSuch && !/guitar|bass|ukulele|banjo|mandolin/i.test(text.slice(Math.max(0, noSuch.index - 40), noSuch.index + noSuch[0].length + 40))) {
    return { mode: 'stop', problem: `Your answer says "${noSuch[0]}", but a ${ws.instrument} has no such string.`, says: `names the strings of a ${ws.instrument} only as the tool listed them (${getTuning(ws.instrument, ws.tuning).strings.length} strings)` };
  }
  const octaves = OCTAVES_OF_MIDDLE_C.exec(text);
  if (octaves) {
    const before = [...text.slice(Math.max(0, octaves.index - 30), octaves.index).matchAll(PITCH)].pop();
    if (before && before[1] === 'C' && !before[2]) {
      const off = Number(before[3]) - 4;
      const want = (WORD_NUMBER[octaves[1].toLowerCase()] ?? 0) * (/below|under/i.test(octaves[2]) ? -1 : 1);
      if (off !== want) {
        return { mode: 'stop', problem: `Your answer says "${before[0]} (${octaves[0]})", but ${before[0]} is ${Math.abs(off)} octave${Math.abs(off) === 1 ? '' : 's'} ${off < 0 ? 'below' : 'above'} middle C (C4).`, says: 'gives the octave of each note as its name shows it, counting from middle C (C4)' };
      }
    }
  }
  if (ws.instrument !== 'piano') {
    const tuned = new Set(TUNINGS_OF(ws.instrument).flatMap((t) => t.strings));
    for (const run of text.matchAll(PITCH_RUN)) {
      const pitches = [...run[0].matchAll(PITCH)].map((m) => 12 * (Number(m[3]) + 1) + pc(parseNote(`${m[1]}${m[2]}`)!));
      if (pitches.some((p) => !tuned.has(p))) {
        const real = TUNINGS_OF(ws.instrument).map((t) => t.name).join('; ');
        return { mode: 'stop', problem: `Your answer lists the notes "${run[0]}" as strings, but the app's ${ws.instrument} tunings are ${real}.`, says: 'lists the strings of a tuning exactly as the app gives it (or says it has no verified list)' };
      }
    }
  }
  if (/\barranged for bass\b|\bbass (?:arrangement|tab)\b/i.test(text) && step.urls?.some((u) => /guitar/i.test(u))) {
    return { mode: 'stop', problem: 'Your answer calls this a bass arrangement, but the tab the app loaded is a guitar tab.', says: 'calls the tab a guitar fingerstyle arrangement, and teaches only the bass notes the card shows' };
  }
  if (BOWED.has(ws.instrument) && /(?<!guitar['’]?s?\s)(?<!\bno\s)(?<!\bwithout\s)\bfrets?\b/i.test(text)) {
    return { mode: 'stop', problem: `Your answer says "frets", but a ${ws.instrument} has no frets.`, says: "names the place by its note and finger instead, or says a guitar's frets for comparison only" };
  }
  if (BOWED.has(ws.instrument)) {
    const fret = BOWED_FRET.exec(text);
    if (fret) return { mode: 'stop', problem: `Your answer says "${fret[0]}", but a ${ws.instrument} has no frets.`, says: "names the place by its note and finger instead (a bowed instrument's fingers are on the fingerboard, in first position unless a teacher says otherwise)" };
  }
  const fifth = ws.instrument !== 'piano' ? FINGER_ABOVE_FOUR.exec(text) : null;
  if (fifth) {
    return { mode: 'stop', problem: `Your answer says "${fifth[0]}", but the fingering hand of a ${ws.instrument} player uses fingers 1 to 4 (index, middle, ring, little). There is no finger 5 or higher.`, says: 'uses only fingers 1 to 4, and gives no finger for a note it has no verified fingering for' };
  }
  // A bowed answer's run of finger numbers (0-1-2-3 on the G string) with no fingers from a tool is a fingering the app did not check.
  if (BOWED.has(ws.instrument) && !step.gaveFingers) {
    const sentence = text.split(/(?<=[.;!?])\s+|\n+/).find((s) => BOWED_FINGER_RUN.test(s) && /\b(?:strings?|fingers?|fingering)\b/i.test(s));
    if (sentence) {
      return { mode: 'stop', problem: `Your answer gives a run of finger numbers ("${BOWED_FINGER_RUN.exec(sentence)?.[0]}") that no tool returned, and the app holds no verified fingering for this passage.`, says: 'gives no finger numbers for the passage, and says the app holds no verified fingering for it, so the learner should use a fingered edition or a teacher' };
    }
  }
  const bowed = findBowedFingerClaims(text, ws.instrument, tuning);
  if (bowed.length) {
    const list = bowed.slice(0, 6).map((c) => `${c.claimed}: ${c.actual}`).join('; ');
    return {
      mode: 'stop',
      problem: `The app checked the fingers in your answer against first position on this ${ws.instrument}: ${list}. A bowed instrument has no frets, and the app knows fingers only in first position (the lists your tools returned).`,
      says: 'takes the wrong fingers back, gives the right finger for any note it lists, and says the app has no verified fingering for the rest (a second octave, a higher position, a shift): the learner should ask a teacher or use a scale book',
    };
  }
  // Piano has no tab: a piano piece is a score or a card, and the answer says so.
  if (ws.instrument === 'piano' && /\btabs?\b/i.test(text)) {
    return { mode: 'stop', problem: 'Your answer calls a piano piece a tab, and piano has no tab.', says: 'calls it a score or a card, not a tab' };
  }
  if (ws.instrument !== 'guitar' && !step.gaveFingers && !step.noFingering && !step.called.includes('lookup_scale') && !step.called.includes('save_practice_plan') && (notedFingers(text) >= 3 || fingerMentions(text) >= 2 || (ws.instrument === 'piano' && (PIANO_FINGER_PAIR.test(text) || PIANO_FINGER_RUN.test(text))))) {
    const hint = ws.instrument === 'piano' ? 'lookup_chord returns the keys and fingers of a piano chord' : 'lookup_chord, fretboard_notes or show_on_fretboard return the fingers';
    return {
      mode: 'stop',
      problem: 'Your answer gives fingers for notes or chords, but no tool this turn returned any, so they are from memory and may be wrong.',
      tools: `${hint}: call the tool for what you described and use its fingers exactly. If you cannot, leave the fingers out and say plainly that these fingers are not checked, so the learner should confirm them with a teacher.`,
      says: 'uses only fingers a tool returned, or none',
      append: 'Either call the tool for what you described and use its fingers exactly, or write one short correction line starting "Correction:" that takes the fingers back and says plainly that these fingers are not checked, so the learner should confirm them with a teacher. Do not repeat the rest of your answer.',
    };
  }
  const stray = step.numerals?.length ? strayNumerals(text, step.numerals) : [];
  if (stray.length) {
    return {
      mode: 'stop',
      problem: `Your answer writes the progression "${stray[0]}" in Roman numerals, but the lookups this turn gave only these numerals: ${[...new Set(step.numerals)].slice(0, 12).join(', ')}. Numerals you recalled or worked out yourself may be wrong.`,
      says: "gives the progression with the numerals the lookup returned (or drops the numerals), in the user's language",
      append: 'Write one short correction line starting "Correction:" that gives the progression with the numerals the lookup returned (or drops the numerals), in the user\'s language. If you meant a different song or a general idea, write nothing at all.',
    };
  }
  if (step.noFingering && FINGER_RUN.test(text)) {
    return { mode: 'stop', problem: 'The scale lookup holds no verified fingering for this scale, yet your answer gives fingers.', says: 'says the app has no verified fingering for this scale, so the learner should check a scale book or ask a teacher, and leaves the fingers out (the notes stay)' };
  }
  if (CLAIMS_DISPLAY.test(text) && !step.called.some((t) => SHOWS.has(t))) {
    if (!final) return 'defer';
    return {
      mode: 'stop',
      problem: 'Your answer says something is on the fretboard, but no display tool ran, so the user sees nothing.',
      tools: 'Call the display tool for what you described now.',
      says: 'describes only what the display tool put on screen',
      append: 'Write nothing more unless the tool result changes what you said.',
    };
  }
  if (!step.called.length && noteNames(text) >= 3) {
    if (!final) return 'defer';
    return {
      mode: 'stop',
      problem: 'You stated note or chord facts without checking them with a tool.',
      tools: 'Check them now with the theory tools (lookup_chord, lookup_scale, interval, key_harmony, fretboard_notes or read_staff) and copy their notes and octaves exactly.',
      says: 'gives only the notes and octaves those tools returned',
      append: 'If anything you wrote was wrong, write one short correction line starting "Correction:", in the user\'s language. If what the tools returned agrees with what you wrote, add nothing at all: no "Correction", no restating the notes, no extra octaves. Never say that your answer is accurate, correct or checked.',
    };
  }
  // An answer whose last line promises a lookup ("I'll look up the notes") has not taught anything yet.
  const lastLine = (text.trim().split(/\n+/).pop() ?? '').split(/(?<=[.!?…])\s+/).pop() ?? '';
  const promise = /^\s*(?:(?:now|next|okay|ok|first|so),?\s+)?(?:I['’]ll|I will|let me(?! know)|I['’]m going to|I am going to)\b/i.test(lastLine) && /\b(look up|check|find|search|pull up|get|show|open|play)\b/i.test(lastLine);
  // A lead-in with a colon ends an answer only when it is the last thing written.
  const leadIn = /:\s*$/.test(lastLine) && /\b(show|look|check|find|search|open|play|here)\b/i.test(lastLine);
  if (promise || (final && leadIn)) {
    return { mode: 'stop', problem: 'Your answer ends on a promise to look something up, so it teaches nothing yet.', says: 'gives the teaching from the tool output instead of saying it will look it up' };
  }
  // Bowed instruments: the app checks first position only. Talk of positions, shifts or fingers must say so and point to a teacher; judged on the whole answer.
  if (BOWED.has(ws.instrument) && /\b(?:positions?|shifts?|shifting)\b/i.test(text) && !(/first[ -]position/i.test(text) && /\b(teacher|teach)\b/i.test(text))) {
    if (!final) return 'defer';
    // A missing disclosure, not a wrong claim: the app adds the line itself after the final answer, so no model step can stall or repeat it.
    return { mode: 'append', line: 'The app checks first position only, so for higher positions and shifts on this instrument, a teacher is the best guide.', problem: 'Your answer teaches positions, shifts or fingers on a bowed instrument, and the app checks first position only.', says: 'says the app checks first position only, and points to a teacher for higher positions and shifts' };
  }
  // A rights claim about a piece is a fact the app checks, not the coach: only a tool may say a work is protected or free.
  const rights = /\b(?:is|it['’]?s|it is|are|stays?|remains?)\s+(?:still\s+)?(?:copyrighted|protected|under copyright|in the public domain|public domain)\b|\b(?:in|into|under)\s+(?:the\s+)?public[- ]domain\b|\bstill under copyright\b/i.exec(text);
  if (rights && !step.sourcedRights) {
    return { mode: 'stop', problem: `Your answer says "${rights[0]}", but no tool checked a piece's rights.`, says: "says only that the app's library does not have the piece, and gives no reason" };
  }
  if (final && step.fromMemory && !/\b(memory|unchecked|unverified|not checked|haven't checked|have not checked)\b/i.test(text)) {
    return { mode: 'add', problem: 'The card was written from memory, not from a checked source, and your answer does not say so.', says: 'says the notes or chords on the card are from memory and unchecked, so the user checks them against a score or recording', append: 'Write one short line saying the notes or chords on the card are from memory and unchecked, so the user checks them against a score or recording. Do not repeat the rest of your answer.' };
  }
  return null;
}

/**
 * The note for an answer the model has finished, written after it was shown: one more step with a note that asks
 * for the fix. Used for an answer with no words at all (the tools ran, nothing was written), and by the tests.
 */
export function reviewAnswer(step: StepView, ws: Workspace): string | null {
  if (!step.text.trim()) {
    // Tools ran but no answer was written: the user sees cards with no explanation.
    const worked = step.called.filter((t) => t !== 'offer_followups' && t !== 'ask_user');
    return worked.length ? `${TAG} Your tools ran but you wrote no answer. Write the answer now from their results, as your instructions describe. Do not call the same tools again.` : null;
  }
  const issue = findIssue(step, ws, true);
  return issue && issue !== 'defer' ? correctionNote(issue) : null;
}

// A full stop after one of these is not the end of a sentence: "Dr. Smith", "e.g. a scale"; and, before a number, "Suite No. 1", "Op. 28".
const ABBREV = /(?:^|[\s(])(?:Dr|Mr|Mrs|Ms|St|vs|cf|approx|e\.g|i\.e)$/;
const ABBREV_BEFORE_NUMBER = /(?:^|[\s(])(?:No|Nos|Op|Vol|Bk|Nr|Pt)$/;

/** The first end of a sentence or line in the text, as the index just after it, or 0 when none has finished yet. */
function sentenceEnd(text: string): number {
  const re = /[.!?…]["'”’)*_\]]*(?=\s)|\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    if (m[0].startsWith('.')) {
      const before = text.slice(0, m.index);
      if (ABBREV.test(before)) continue;
      if (ABBREV_BEFORE_NUMBER.test(before)) {
        const rest = text.slice(end);
        // The next word has not arrived yet: wait, so a number is not cut off from its "No.".
        if (/^\s*$/.test(rest)) return 0;
        if (/^\s+\d/.test(rest)) continue;
      }
    }
    return end;
  }
  return 0;
}

export interface Gate {
  /** False once the answer has been reviewed: from then on nothing is held. */
  active(): boolean;
  /** Everything the step has said so far (the earlier steps' words are the gate's own business). */
  check(draft: string, final: boolean): Issue | 'defer' | null;
  /** The check found something: the sentence it stopped at, and what was wrong. */
  onIssue(issue: Issue, held: string): void;
}

/**
 * Reads each answer one sentence ahead of the user. A sentence goes out once the answer so far passes the checks;
 * the first sentence that does not is held back with the rest of that step's words, and the model is asked to
 * carry on from there with it put right (see stopNote). So a wrong shape, fret, finger or numeral is not shown and
 * then corrected: it is never shown. A claim that depends on what the step goes on to do (that a card is on screen)
 * waits for the step to end. Streaming is otherwise unchanged. One review per answer: after it, text passes straight through.
 */
export function gateGuard(gate: Gate): StreamTextTransform<ToolSet> {
  return () => {
    let leftOut = false; // the fixed line for what could not be checked has gone out
    let id = 'text';
    let open = false; // a text block is open downstream
    let shown = '';
    let pending = '';
    let hasTools = false;
    let deferred = false;
    let stopped = false;
    // Words that wait for the whole answer carry over a tool step, and are judged with the words that follow.
    let carry = '';
    // What earlier steps already showed: a step that carries on after a stop often starts over, and the user has read that part.
    let before = '';
    let skipping = false;

    const reset = () => { before += shown; shown = ''; pending = ''; hasTools = false; deferred = false; stopped = false; open = false; };
    const plain = (t: string) => t.toLowerCase().replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
    const repeated = (t: string) => { const n = plain(t); return n.length >= 25 && plain(before).includes(n); };
    // The sentences at the start of a step that the user has already read are dropped; the first new words end the skipping.
    const dropRepeats = (text: string): string => {
      while (skipping && text) {
        const end = sentenceEnd(text);
        const sentence = end ? text.slice(0, end) : text;
        if (!repeated(sentence)) { skipping = false; return text; }
        text = end ? text.slice(end) : '';
        if (!end) return '';
      }
      return text;
    };
    const send = (c: TransformStreamDefaultController, text: string) => {
      if (!text) return;
      if (!open) { c.enqueue({ type: 'text-start', id } as never); open = true; }
      c.enqueue({ type: 'text-delta', id, text } as never);
      shown += text;
    };
    const close = (c: TransformStreamDefaultController) => {
      if (open) c.enqueue({ type: 'text-end', id } as never);
      open = false;
    };
    // A dropped connection: words still held are checked as they stand (the answer will not end), and a stop-level claim is withheld.
    const releaseHeld = (c: TransformStreamDefaultController) => {
      const held = carry + pending;
      carry = '';
      pending = '';
      if (stopped || !held) return;
      const r = gate.check(shown + held, false);
      if (r && r !== 'defer' && r.mode === 'stop') return;
      send(c, held);
    };
    const stop = (c: TransformStreamDefaultController, issue: Issue, held: string) => {
      stopped = true;
      pending = '';
      // The reviews are spent: the model is not asked again, so what still fails the checks is left out, once, with a plain line saying so.
      if (!gate.active()) {
        if (!leftOut) {
          leftOut = true;
          send(c, `${shown && !/\s$/.test(shown) ? '\n\n' : ''}${LEFT_OUT}`);
        }
        return;
      }
      gate.onIssue(issue, held.trim());
    };
    // Sentences that pass go out; the first that does not stops the step's words.
    const advance = (c: TransformStreamDefaultController) => {
      while (!stopped && !deferred) {
        const end = sentenceEnd(pending);
        if (!end) return;
        if (skipping) {
          const rest = dropRepeats(pending);
          if (rest !== pending) { pending = rest; continue; }
        }
        const sentence = pending.slice(0, end);
        const r = gate.check(shown + sentence, false);
        if (r === 'defer') { deferred = true; return; }
        if (r) { stop(c, r, sentence); return; }
        send(c, sentence);
        pending = pending.slice(end);
      }
    };
    // The step has ended (or is about to call a tool): what is left goes out, or is judged now.
    const settle = (c: TransformStreamDefaultController, endOfStep: boolean) => {
      if (skipping && pending) pending = dropRepeats(pending);
      if (!stopped && pending) {
        // A step's last words are checked as a whole answer when nothing follows them; before a tool call they are checked as they stand.
        const r = endOfStep && !hasTools ? gate.check(shown + pending, true) : gate.check(shown + pending, false);
        if (r === 'defer') {
          carry = pending;
          pending = '';
        } else if (r) {
          if (r.mode === 'append') { send(c, pending + (r.line ? `\n\n${r.line}` : '')); pending = ''; gate.onIssue(r, ''); }
          else if (r.mode === 'add') { send(c, pending); pending = ''; gate.onIssue(r, ''); }
          else stop(c, r, pending);
        } else {
          send(c, pending);
          pending = '';
        }
      } else if (!stopped && endOfStep && !hasTools) {
        // Everything already went out; only a check on the whole answer is left (a line the answer lacks).
        const r = gate.check(shown, true);
        if (r && r !== 'defer') {
          if (r.mode === 'append' && r.line) send(c, `\n\n${r.line}`);
          gate.onIssue(r, '');
        }
      }
      close(c);
    };

    return new TransformStream({
      transform(part, c) {
        if (part.type === 'start-step') {
          reset();
          skipping = before.trim().length > 0;
          if (carry) {
            pending = carry;
            carry = '';
          }
          c.enqueue(part);
          return;
        }
        switch (part.type) {
          case 'text-start':
            id = part.id;
            return;
          case 'text-delta':
            if (stopped) return;
            pending += part.text;
            advance(c);
            return;
          case 'text-end':
            return;
          case 'tool-input-start':
          case 'tool-call':
            if (!hasTools) {
              hasTools = true;
              deferred = false;
              settle(c, false);
            }
            c.enqueue(part);
            return;
          case 'finish-step':
            settle(c, true);
            c.enqueue(part);
            reset();
            return;
          case 'error':
            // A dropped connection: what was held is released, so the cut guard sees the whole answer.
            releaseHeld(c);
            close(c);
            c.enqueue(part);
            return;
          default:
            c.enqueue(part);
        }
      },
      flush(c) {
        if (!stopped && (carry || pending)) send(c, carry + pending);
        carry = '';
        pending = '';
        close(c);
      },
    });
  };
}

/** What the learner reads in place of words the app could not check once its reviews were spent. */
export const LEFT_OUT = 'The app could not check the rest of this answer, so confirm it with a teacher.';

export const CUT_NOTE = 'The connection to the model dropped before I finished. Say “carry on” and I will pick up from here.';

/**
 * A provider that drops mid-answer, after most of it has streamed, should not
 * turn a nearly whole answer into an error. Once enough text has gone out, an
 * error ends the answer with a short note instead; before that, it stays an
 * error, so the browser offers to send the message again.
 */
export function cutGuard(onCut?: (err: unknown) => void, minChars = 160): StreamTextTransform<ToolSet> {
  return () => {
    let sent = 0;
    let cut = false;
    return new TransformStream({
      transform(part, controller) {
        if (part.type === 'text-delta') sent += part.text.length;
        if (part.type === 'error' && sent >= minChars && !cut) {
          cut = true;
          onCut?.(part.error);
          controller.enqueue({ type: 'text-start', id: 'cut-note' } as never);
          controller.enqueue({ type: 'text-delta', id: 'cut-note', text: `\n\n_${CUT_NOTE}_` } as never);
          controller.enqueue({ type: 'text-end', id: 'cut-note' } as never);
          return;
        }
        if (cut && part.type === 'error') return;
        controller.enqueue(part);
      },
    });
  };
}

/** A tool call some models write as text (`<tool_call>name<arg_key>…</tool_call>`) instead of calling it. */
const CALL_OPEN = /<(tool_call|function_call|\|tool_call_begin\|)>/;
const CALL_CLOSE = /<\/(tool_call|function_call)>|<\|tool_call_end\|>/;
export const SILENT_NOTE = 'I ran out of steps before writing this up. The cards above show what I found; send "continue" and I will explain them.';

/**
 * Strips tool calls written as text, so the user never sees the markup, and makes sure an answer
 * whose tools ran but that wrote nothing at all still ends with a plain sentence rather than silence.
 */
export function markupGuard(onEvent?: (what: 'markup' | 'silent') => void): StreamTextTransform<ToolSet> {
  return () => {
    let inCall = false;
    let hold = '';
    let wrote = false;
    let worked = false;
    let asked = false;
    return new TransformStream({
      transform(part, controller) {
        if (part.type === 'tool-call') {
          if (part.toolName === 'ask_user' || part.toolName === 'offer_followups') asked = true;
          else worked = true;
        }
        if (part.type === 'finish' && worked && !wrote && !asked) {
          onEvent?.('silent');
          controller.enqueue({ type: 'text-start', id: 'silent-note' } as never);
          controller.enqueue({ type: 'text-delta', id: 'silent-note', text: SILENT_NOTE } as never);
          controller.enqueue({ type: 'text-end', id: 'silent-note' } as never);
        }
        // A held "<" that never became a tag is ordinary text: it goes out before its text block closes.
        if (part.type === 'text-end' && hold) {
          if (!inCall && !/^<\|?[a-z_]*$/i.test(hold)) controller.enqueue({ type: 'text-delta', id: part.id, text: hold } as never);
          hold = '';
        }
        if (part.type !== 'text-delta') {
          controller.enqueue(part);
          return;
        }
        let text = hold + part.text;
        hold = '';
        let out = '';
        while (text) {
          if (inCall) {
            const m = CALL_CLOSE.exec(text);
            if (!m) {
              text = '';
              break;
            }
            text = text.slice(m.index + m[0].length);
            inCall = false;
            continue;
          }
          const m = CALL_OPEN.exec(text);
          if (m) {
            out += text.slice(0, m.index);
            text = text.slice(m.index + m[0].length);
            inCall = true;
            onEvent?.('markup');
            continue;
          }
          // A tag split across deltas: keep a trailing "<…" back until the next one decides it.
          const lt = text.lastIndexOf('<');
          if (lt >= 0 && text.length - lt < 22 && !text.slice(lt).includes('>')) {
            out += text.slice(0, lt);
            hold = text.slice(lt);
          } else out += text;
          text = '';
        }
        if (out) {
          if (out.trim()) wrote = true;
          controller.enqueue({ ...part, text: out });
        }
      },
    });
  };
}
