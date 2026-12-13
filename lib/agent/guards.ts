import { findBowedFingerClaims, findFretClaims, findOpenClashes, findOpenStringClaims } from '../coach/fretclaims';
import type { StreamTextTransform, ToolSet } from 'ai';
import { findShapes } from '../coach/shapes';
import { parseChordSymbol } from '../theory/chords';
import { commonVoicing } from '../theory/voicings';
import { getTuning } from '../theory/instruments';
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
/** "the 12th fret", "fret 3": a place on a fretted instrument, said of one that has no frets. ("No frets" is a fact, not a claim.) */
const BOWED_FRET = /\b(?:\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth)\s+fret\b|\bfret\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i;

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

export function reviewAnswer(step: StepView, ws: Workspace): string | null {
  const text = step.text;
  if (!text.trim()) {
    // Tools ran but no answer was written: the user sees cards with no explanation.
    const worked = step.called.filter((t) => t !== 'offer_followups' && t !== 'ask_user');
    return worked.length ? '[App check, not from the user] Your tools ran but you wrote no answer. Write the answer now from their results, as your instructions describe. Do not call the same tools again.' : null;
  }
  const tuning = getTuning(ws.instrument, ws.tuning);
  const wrong = findShapes(text, tuning, ws.accidentals === 'sharps' ? 'sharps' : 'flats').filter((f) => f.verdict === 'mismatch');
  if (wrong.length) {
    // The engine's own shape for each claimed chord goes in the note, so the correction cannot repeat the mistake.
    const right = (name: string) => {
      const c = parseChordSymbol(name);
      const v = c && commonVoicing(c, tuning);
      return v ? `; the usual ${c!.label} here is ${v.frets.map((x) => (x === null ? 'x' : x)).join('-')}` : '';
    };
    const list = wrong.map((f) => `${f.frets.map((x) => (x === null ? 'x' : x)).join(' ')} is ${f.actual}, not ${f.claimed}${f.claimed ? right(f.claimed) : ''}`).join('; ');
    return `[App check, not from the user] The app's theory engine read the shapes in your answer (${tuning.strings.length} strings, lowest-listed first): ${list}. Write one short correction line starting "Correction:" that gives the usual shape named here, in the user's language. Do not repeat the rest of your answer.`;
  }
  const frets = findFretClaims(text, tuning).filter((f) => f.verdict === 'mismatch');
  if (frets.length) {
    const list = frets.map((f) => `fret ${f.fret} on the ${f.string} string is ${f.actual}, not ${f.claimed}`).join('; ');
    return `[App check, not from the user] The app's fretboard engine read the notes in your answer (${ws.tuning} tuning): ${list}. Check with fretboard_notes if you need to, then write one short correction line starting "Correction:" that says which fret and string really give the note, in the user's language. Do not repeat the rest of your answer.`;
  }
  const clashes = findOpenClashes(text, tuning);
  if (clashes.length) {
    const list = clashes.map((c) => `"${c.sentence}" calls the ${c.string} string open and also frets it at fret ${c.fret}`).join('; ');
    return `[App check, not from the user] The app read your answer: ${list}. One shape cannot do both. Check the shape with chord_voicings (its byString lists every string), then write one short correction line starting "Correction:" that says which strings are open, in the user's language. Do not repeat the rest of your answer.`;
  }
  const openClaims = findOpenStringClaims(text, tuning);
  if (openClaims.length) {
    const open = tuning.strings.map((m) => `${['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`).join(', ');
    const list = openClaims.map((c) => `${c.claimed} is not an open string here (it is ${c.expected})`).join('; ');
    return `[App check, not from the user] The app read the open strings in your answer: ${list}. This ${ws.instrument} in ${ws.tuning} tuning has open strings ${open} (lowest first). Write one short correction line starting "Correction:" that names the open strings exactly as listed here. Do not repeat the rest of your answer.`;
  }
  if (BOWED.has(ws.instrument)) {
    const fret = BOWED_FRET.exec(text);
    if (fret) {
      return `[App check, not from the user] Your answer says "${fret[0]}", but a ${ws.instrument} has no frets. Write one short correction line starting "Correction:" that takes it back and names the place by its note and finger instead (a bowed instrument's fingers are on the fingerboard, in first position unless a teacher says otherwise). The user cannot see this check: do not mention it. Do not repeat the rest of your answer.`;
    }
  }
  const bowed = findBowedFingerClaims(text, ws.instrument, tuning);
  if (bowed.length) {
    const list = bowed.slice(0, 6).map((c) => `${c.claimed}: ${c.actual}`).join('; ');
    return `[App check, not from the user] The app checked the fingers in your answer against first position on this ${ws.instrument}: ${list}. A bowed instrument has no frets, and the app knows fingers only in first position (the lists your tools returned). Write one short correction line starting "Correction:" that takes the wrong fingers back, gives the right finger for any note it lists, and says the app has no verified fingering for the rest (a second octave, a higher position, a shift): the learner should ask a teacher or use a scale book. The user cannot see tools or this check: do not mention them. Do not repeat the rest of your answer.`;
  }
  if (ws.instrument !== 'guitar' && !step.gaveFingers && notedFingers(text) >= 3) {
    return `[App check, not from the user] Your answer gives fingers for notes or chords, but no tool this turn returned any, so they are from memory and may be wrong. ${ws.instrument === 'piano' ? 'lookup_chord returns the keys and fingers of a piano chord' : 'lookup_chord, fretboard_notes or show_on_fretboard return the fingers'}. Either call the tool for what you described and use its fingers exactly, or write one short correction line starting "Correction:" that takes the fingers back and says plainly that these fingers are not checked, so the learner should confirm them with a teacher. The user cannot see tools or this check: do not mention them. Do not repeat the rest of your answer.`;
  }
  if (CLAIMS_DISPLAY.test(text) && !step.called.some((t) => SHOWS.has(t))) {
    return '[App check, not from the user] Your answer says something is on the fretboard, but no display tool ran, so the user sees nothing. Call the display tool for what you described now. Write nothing more unless the tool result changes what you said.';
  }
  if (!step.called.length && noteNames(text) >= 3) {
    return '[App check, not from the user] You stated note or chord facts without checking them with a tool. Check them now with the theory tools (lookup_chord, lookup_scale, interval, key_harmony, fretboard_notes or read_staff) and copy their notes and octaves exactly. If anything you wrote was wrong, write one short correction line starting "Correction:", in the user\'s language. If what the tools returned agrees with what you wrote, add nothing at all: no "Correction", no restating the notes, no extra octaves. The user cannot see this check, so never mention it or say that your answer is accurate, correct or checked.';
  }
  if (step.noFingering && FINGER_RUN.test(text)) {
    return '[App check, not from the user] The scale lookup holds no verified fingering for this scale, yet your answer gives fingers. Write one short correction line: say the app has no verified fingering for this scale, so the learner should check a scale book or ask a teacher, and take the fingers back. The notes stay. Do not repeat the rest of your answer.';
  }
  if (step.fromMemory && !/\b(memory|unchecked|unverified|not checked|haven't checked|have not checked)\b/i.test(text)) {
    return '[App check, not from the user] The card was written from memory, not from a checked source, and your answer does not say so. Write one short line saying the notes or chords on the card are from memory and unchecked, so the user checks them against a score or recording. Do not repeat the rest of your answer.';
  }
  return null;
}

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
