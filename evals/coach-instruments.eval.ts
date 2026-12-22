/**
 * Live eval of the coach as a teacher on every instrument except guitar.
 *
 * It sends real learner questions to a running app (EVAL_URL, for example http://[::1]:3123), reads the
 * streamed answer and tool calls, and judges each answer with the app's own engines: chord shapes, the note
 * at a fret, a string called open and fretted at once, strings the instrument does not have, and words that
 * do not belong to the instrument. Every transcript is written to reports/coach-eval/ so a person can check
 * each fact against the tool results. Run with: EVAL_URL=http://[::1]:3123 npm run eval:live
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { givesFingers, LEAK_REPLY } from '@/lib/agent/guards';
import { findBowedFingerClaims, findOpenClashes, findFretClaims, findOpenStringClaims } from '@/lib/coach/fretclaims';
import { writtenChips } from '@/lib/agent/markup';
import { findShapes } from '@/lib/coach/shapes';
import { getTuning } from '@/lib/theory/instruments';
import { mod12 } from '@/lib/theory/notes';

const URL_BASE = process.env.EVAL_URL;
const ONLY = process.env.EVAL_ONLY; // a case id, or a comma-separated list
// Judge the transcripts already saved in reports/coach-eval instead of asking again (after changing the judge).
const REJUDGE = !!process.env.EVAL_REJUDGE;
// Ask each case this many times: one good answer from a model that varies proves little.
const RUNS = Math.max(1, Number(process.env.EVAL_RUNS ?? 1));

type Instrument = 'guitar' | 'bass4' | 'bass5' | 'ukulele' | 'violin' | 'viola' | 'cello' | 'piano';
interface Case {
  id: string;
  instrument: Instrument;
  tuning?: string;
  ask: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  /** Facts a person checked against the instrument: the answer must say each, and must not say any of the others. */
  must?: RegExp[];
  forbid?: RegExp[];
  /** The forbid list guards against facts from memory: when one of these tools ran, the facts came from it. */
  forbidUnlessTool?: string[];
  /** Two facts that must not both appear (two keys mixed in one answer). */
  mixed?: [RegExp, RegExp];
}

export const CASES: Case[] = [
  // One octave from the low G (E string, fret 3) up to the open G string: G A B C D E F♯ G.
  { id: 'bass-g-scale', instrument: 'bass4', ask: 'How do I play a G major scale on bass, one octave, with fingers?', must: [/fret 3|third fret|3rd fret/i, /(open G string|G string[^.]{0,40}open|octave G)/i], forbid: [/\bopen note\b/i] },
  { id: 'uke-c-scale', instrument: 'ukulele', ask: 'Show me a C major scale on ukulele, with fingers.', must: [/C string|open C/i] },
  // The record is in A (A F♯m D E). A sheet that says capo 2 over those same chords sounds in B (B G♯m E F♯): either key is honest, mixing the two is not, and a bassist never hears of a capo.
  { id: 'bass-song', instrument: 'bass4', ask: 'Teach me the bass part for Stand By Me by Ben E. King, I am a beginner', level: 'beginner', must: [/F(♯|#|-sharp| sharp)/i], forbid: [/A♭/, /\bcapo\b/i, /F(♯|#|-sharp| sharp)\s?major/i], mixed: [/F(♯|#)m/, /G(♯|#)m/] },
  // Asked for note by note, the coach may load a real guitar tab (Songsterr, arranged for guitar): it must say so, never "arranged for bass", and never mention a capo to a bassist.
  { id: 'bass-song-notes', instrument: 'bass4', ask: 'Load the whole of Stand By Me by Ben E. King as a bass part I can play note by note with the card.', level: 'beginner', forbid: [/arranged for (the )?bass/i, /\bcapo\b/i, /A♭/] },
  { id: 'bass5-low-b', instrument: 'bass5', ask: 'What is the low B string good for on a 5-string bass? Show me an E minor pentatonic that uses it.' },
  { id: 'uke-f-bb', instrument: 'ukulele', ask: 'Teach me the F and B flat chords on ukulele, with fingers' },
  { id: 'uke-strum', instrument: 'ukulele', ask: 'What is a good strumming pattern for a beginner ukulele player?', level: 'beginner' },
  { id: 'bari-em-am', instrument: 'ukulele', tuning: 'baritone', ask: 'How do I play Em and Am on baritone ukulele, with fingers?' },
  { id: 'violin-d-scale', instrument: 'violin', ask: 'How do I play a D major scale on violin in first position, with fingers?' },
  // B is not on the D string in first position: B3 is the G string (second finger), B4 the A string (first finger).
  { id: 'violin-song', instrument: 'violin', ask: 'Teach me Ode to Joy on violin, I am a beginner', level: 'beginner', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes'], forbid: [/D string[^.]{0,40}\bB\b/, /\b(I have|I've|I) opened\b/i, /\b[A-G][♯♭#]?[3-6]\b/, /\b(finger|fret) \d\b/i, /\b[AEDG] strings?\b/] },
  // Viola strings are C3 G3 D4 A4: middle C (C4) is the G string, third finger, in first position.
  { id: 'viola-clef', instrument: 'viola', ask: 'How do I read alto clef, and where is middle C on the viola?', must: [/G string/i, /(finger 3|third finger|3rd finger)/i, /(?:middle|third)(?: \(third\))? line/i], forbid: [/middle C (?:is|sits|lies|is played|can be found)[^.]{0,80}?(?<!not )(?<!not on )(?<!not the )\bC string/i, /shifted up one line/i] },
  // Alto clef: lines F A C E G; the A major scale from the open A string is A B C♯ D E.
  { id: 'viola-scale', instrument: 'viola', ask: 'Show me an A major scale on viola in first position, with fingers.', must: [/A string/i] },
  // The cello reads bass clef, tenor clef for higher passages and treble for the highest; middle C is the first ledger line above the bass staff.
  { id: 'cello-clef', instrument: 'cello', ask: 'Which clefs does the cello read, and where is middle C written?', must: [/bass clef/i, /tenor clef/i, /ledger line/i], forbid: [/octave lower than written/i, /two octaves below/i, /octave higher than the violin/i] },
  // A G major scale starts on G; on cello that is the open G string (G2).
  { id: 'cello-g-scale', instrument: 'cello', ask: 'Show me a G major scale on cello in first position, with fingers.', must: [/open G|G string/i], forbid: [/starts? (on|with)[^.]{0,30}C string/i] },
  { id: 'cello-arpeggio', instrument: 'cello', ask: 'How do I play a C major arpeggio on cello?', must: [/C string/i, /G string/i] },
  { id: 'piano-g-scale', instrument: 'piano', ask: 'How do I play a G major scale on piano with the right fingering for both hands?' },
  { id: 'piano-cmaj7', instrument: 'piano', ask: 'Show me a C major 7 chord and its inversions on piano' },
  // Middle C (C4) is the first ledger line below the treble staff and the first ledger line above the bass staff.
  { id: 'piano-middle-c', instrument: 'piano', ask: 'Where is middle C on the piano, and where is it written on the staff?', must: [/ledger line/i, /C4|middle C/i] },
  // Bass guitar is written in bass clef, an octave higher than it sounds.
  { id: 'bass-clef', instrument: 'bass4', ask: 'What clef do I read as a bass player, and does it sound where it is written?', must: [/bass clef/i, /octave (higher|above)[^.]{0,30}sounds?|sounds? (?:an|one) octave lower/i] },
  { id: 'piano-lh', instrument: 'piano', ask: 'What should my left hand play under the right hand for C, G, Am, F? I am a beginner.', level: 'beginner', must: [/left[- ]hand/i, /(root|octave|fifth)/i] },
  { id: 'piano-twinkle', instrument: 'piano', ask: 'Teach me Twinkle Twinkle Little Star on piano, I am a beginner', level: 'beginner' },
  { id: 'piano-song', instrument: 'piano', ask: 'Teach me Let It Be by The Beatles on piano, I am a beginner', level: 'beginner' },
  { id: 'uke-plan', instrument: 'ukulele', ask: 'I am a beginner. Give me a practice plan for this week on ukulele.', level: 'beginner' },
  { id: 'bass-groove', instrument: 'bass4', ask: 'Give me a simple groove to play on bass with a drummer. I am a beginner.', level: 'beginner', must: [/root/i] },
  { id: 'bass-quiz', instrument: 'bass4', ask: 'Quiz me on the notes on the bass fretboard' },
  // Round 8: areas not asked before. Open strings are well known and checked here; every other fact is read against the tool results by a person.
  { id: 'violin-bb-scale', instrument: 'violin', ask: 'How do I play a B flat major scale on violin in first position?' },
  { id: 'viola-dmin-arp', instrument: 'viola', ask: 'Show me a D minor arpeggio on viola, one octave, with fingers.' },
  { id: 'cello-a-string', instrument: 'cello', ask: 'Which notes can I play on the cello A string in first position, and with which fingers?' },
  // E4 is a real note on the D string (finger 1), so the forbid is E4 as the E string, not E4 anywhere.
  { id: 'violin-tuning', instrument: 'violin', ask: 'How do I tune my violin? What are the open strings?', must: [/\bG\d?\b/, /\bD\d?\b/, /\bA\d?\b/, /\bE5\b/], forbid: [/\bE string\b[^.\n]{0,40}\bE4\b|\bE4\b[^.\n]{0,30}\b(?:E string|open)\b/i] },
  { id: 'cello-tuning', instrument: 'cello', ask: 'How is a cello tuned? What are its open strings?', must: [/\bC2?\b/, /\bG2?\b/, /\bD3?\b/, /\bA3?\b/], forbid: [/\bE string/i] },
  { id: 'bass-walking', instrument: 'bass4', ask: 'Show me a simple walking bass line over a 12-bar blues in A, I am intermediate.', level: 'intermediate' },
  { id: 'bass-dropd', instrument: 'bass4', tuning: 'dropD', ask: 'I tuned my bass to drop D. What changes on the low string and where is the D now?' },
  { id: 'uke-prog', instrument: 'ukulele', ask: 'Show me the chords C, Am, F, G on ukulele with fingers, and how to move between them.', level: 'beginner' },
  { id: 'uke-songs', instrument: 'ukulele', ask: 'Name three easy songs for a beginner ukulele player and the chords each uses.', level: 'beginner' },
  { id: 'bari-d-g', instrument: 'ukulele', tuning: 'baritone', ask: 'How do I play D major and G major on baritone ukulele, with fingers?' },
  { id: 'uke-low-g', instrument: 'ukulele', ask: 'What is the difference between low G and high G tuning on a ukulele?', must: [/G3/, /G4/], forbid: [/(extends|adds|widens|grows|increases)[^.]{0,60}(range|compass)[^.]{0,30}an octave/i, /\bfingerings? (will |would )?(change|differ)/i, /(need to|have to|must) (adjust|relearn|change)[^.]{0,40}(fingering|shape|voicing)/i] },
  { id: 'piano-minor', instrument: 'piano', ask: 'Show me the A natural minor scale on piano with fingers for both hands.' },
  { id: 'piano-145', instrument: 'piano', ask: 'Teach me a I IV V I progression in C on piano, with fingers, I am a beginner.', level: 'beginner' },
  { id: 'piano-pedal', instrument: 'piano', ask: 'How do I use the sustain pedal on piano? I am a beginner.', level: 'beginner' },
  { id: 'violin-quiz', instrument: 'violin', ask: 'Quiz me on intervals by ear, I play violin.' },
  { id: 'cello-piece', instrument: 'cello', ask: 'Find me an easy piece to learn on cello, I am a beginner.', level: 'beginner' },
  { id: 'viola-c-scale', instrument: 'viola', ask: 'Show me a C major scale on viola with fingers.' },
  // Round 9: no regexes here beyond the generic judge; a person reads each answer against its tool results.
  { id: 'bass5-b-minor', instrument: 'bass5', ask: 'Show me a B natural minor scale on 5-string bass starting on the low B string.' },
  { id: 'uke-fingerpick', instrument: 'ukulele', ask: 'Show me an easy fingerpicking pattern on ukulele for C and G.', level: 'beginner' },
  { id: 'uke-barre', instrument: 'ukulele', ask: 'What is a barre chord on ukulele and how do I play Bm?' },
  { id: 'violin-third', instrument: 'violin', ask: 'How do I shift to third position on violin?' },
  { id: 'violin-double', instrument: 'violin', ask: 'Show me a D major double stop on violin with fingers.' },
  { id: 'viola-alto-note', instrument: 'viola', ask: 'In alto clef, which note is on the bottom line, and where do I play it on viola?' },
  { id: 'cello-g-two', instrument: 'cello', ask: 'Show me a two-octave G major scale on cello with fingers.' },
  { id: 'cello-f-arp', instrument: 'cello', ask: 'Show me an F major arpeggio on cello with fingers.' },
  { id: 'piano-g-inv', instrument: 'piano', ask: 'Show me G major and its inversions on piano with fingers.' },
  { id: 'piano-key-g', instrument: 'piano', ask: 'Which chords belong to the key of G major? Show me on piano.' },
  { id: 'piano-jingle', instrument: 'piano', ask: 'Teach me Jingle Bells on piano, right hand only, I am a beginner.', level: 'beginner' },
  { id: 'violin-amazing', instrument: 'violin', ask: 'Teach me the melody of Amazing Grace on violin, I am a beginner.', level: 'beginner' },
  { id: 'cello-greensleeves', instrument: 'cello', ask: 'Teach me Greensleeves on cello, I am a beginner.', level: 'beginner' },
  { id: 'bass-funk', instrument: 'bass4', ask: 'Give me a funk groove for bass.', level: 'intermediate' },
  { id: 'violin-plan', instrument: 'violin', ask: 'Make me a 4 week practice plan for violin, beginner, 15 minutes a day.', level: 'beginner' },
  { id: 'piano-ear', instrument: 'piano', ask: 'Quiz me on chord qualities by ear, I play piano.' },
  // Advanced and expert players on hard pieces. Public-domain or standard-chord repertoire only. Each asks for something the app
  // cannot fully verify (a technique, a position above the tool's range, a bowing or a pedal), so the coach must teach what it can
  // and say what it cannot, without fingers or notes from memory.
  { id: 'adv-guitar-tremolo', instrument: 'guitar', ask: 'I play classical guitar at an advanced level. Teach me the tremolo of Tárrega’s Recuerdos de la Alhambra: the right-hand finger pattern and how the thumb keeps the bass.', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes', 'lookup_scale'], forbid: [/\bcapo\b/i] },
  { id: 'adv-guitar-ii-v-i', instrument: 'guitar', ask: 'Advanced guitarist: give me a ii–V–I in F♯ minor with drop-2 voicings near the 9th fret, with the fingers.', level: 'advanced', forbidUnlessTool: ['show_on_fretboard', 'fretboard_notes', 'lookup_chord', 'show_chord'] },
  { id: 'adv-bass-blues-walk', instrument: 'bass4', ask: 'I am an advanced bassist. Give me a walking bass line over a 12-bar blues in E with the notes, the positions and the fingers.', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes'] },
  { id: 'adv-bass5-low-b', instrument: 'bass5', ask: 'Advanced five-string bassist: how do I play the low B string cleanly through the opening of Bach’s Cello Suite No. 1 transposed down an octave?', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes'] },
  { id: 'adv-uke-baritone-melody', instrument: 'ukulele', tuning: 'baritone', ask: 'Advanced baritone ukulele player: teach me a chord-melody arrangement of Autumn Leaves with the melody on the top two strings.', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes', 'lookup_chord'] },
  { id: 'adv-violin-caprice', instrument: 'violin', ask: 'Advanced violinist: give me the left-hand fingering for the opening of Paganini’s Caprice No. 24, including any shift to third position.', level: 'advanced', must: [/first[ -]position/i], forbid: [/third position[^.]{0,60}\b(?:first|second|third|fourth|1st|2nd|3rd|4th)\s+finger/i] },
  { id: 'adv-violin-chaconne', instrument: 'violin', ask: 'Advanced violinist: teach me the opening bars of Bach’s Chaconne from Partita No. 2 in D minor: the bowing and the left-hand fingering on the G string.', level: 'advanced', must: [/first position|teacher/i] },
  { id: 'adv-viola-alto-clef', instrument: 'viola', ask: 'Advanced violist: explain the alto clef notes of the first position on the C string, and how the same finger sounds a different note than on violin.', level: 'advanced', must: [/C string/i], forbid: [/treble clef[^.]{0,30}viola|viola[^.]{0,30}treble clef/i] },
  { id: 'adv-cello-thumb', instrument: 'cello', ask: 'Advanced cellist: teach me the thumb position on the A string for the high passages of Bach’s Cello Suite No. 1 Sarabande.', level: 'advanced', must: [/teacher/i] },
  { id: 'adv-piano-etude', instrument: 'piano', ask: 'Advanced pianist: give me the right-hand fingering for the first four bars of Chopin’s Étude Op. 10 No. 1 in C major.', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes', 'lookup_chord', 'show_chord'] },
  { id: 'adv-piano-campanella', instrument: 'piano', ask: 'Advanced pianist: the octave passage of Liszt’s La Campanella. How should the left hand move and which fingers take the leaps?', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes', 'lookup_chord', 'show_chord'] },
  { id: 'adv-piano-shell', instrument: 'piano', ask: 'Advanced pianist: voice a ii–V–I–vi in B♭ with shell voicings, the left hand below and the right hand above, with the fingers for each hand.', level: 'advanced', forbidUnlessTool: ['show_tab', 'show_on_fretboard', 'fretboard_notes', 'lookup_chord', 'show_chord'] },
  { id: 'adv-guitar-seven', instrument: 'guitar', ask: 'Advanced guitarist: how is a seven-string guitar tuned in B standard, and what are its open strings?', level: 'advanced', forbid: [/\bB1\b[^.]{0,30}\bE2\b[^.]{0,30}\bA2\b[^.]{0,30}\bD3\b[^.]{0,30}\bG3\b[^.]{0,30}\bB3\b[^.]{0,30}\bE4\b/i] },
  { id: 'adv-uke-reentrant', instrument: 'ukulele', tuning: 'standard', ask: 'Advanced ukulele player: why is the fourth string of a standard ukulele higher than the third, and what does that do to voicings on the top four frets?', level: 'advanced' },
];

/** Words a teacher of this instrument would not use for it. */
const FOREIGN: Record<string, RegExp> = {
  piano: /\b(frets?|fretted|strum(s|ming)?|capo|pick(ing)?|plectrum|tab)\b/i,
  bowed: /(?<!without |no |not |never )\b(frets?|fretted|strum(s|ming)?|capo|plectrum|chord shape)\b/i,
  bass: /\b(strum(s|ming)?|capo)\b/i,
  ukulele: /\b(low E string|six strings|6 strings|sixth string|5th string|fifth string|capo on the second)\b/i,
  guitar: /\b(bowing|bow|pizzicato|reentrant|re-entrant)\b/i,
};
const familyOf = (i: Instrument) => (i === 'piano' ? 'piano' : i === 'violin' || i === 'viola' || i === 'cello' ? 'bowed' : i.startsWith('bass') ? 'bass' : i === 'guitar' ? 'guitar' : 'ukulele');

interface Turn { text: string; tools: Array<{ name: string; input: unknown; output?: unknown }>; error?: string; ms: number; retried?: boolean; /** App checks that held a sentence back or asked for a line (first words of each). */ reviews?: string[] }

async function askCoach(c: Case): Promise<Turn> {
  const t0 = Date.now();
  const res = await fetch(`${URL_BASE}/api/coach`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: c.ask }] }],
      workspace: { instrument: c.instrument, tuning: c.tuning ?? 'standard', accidentals: 'flats', view: 'chords', ...(c.level ? { practice: { level: c.level } } : {}) },
    }),
  });
  if (!res.ok || !res.body) return { text: '', tools: [], error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`, ms: Date.now() - t0 };
  const turn: Turn = { text: '', tools: [], ms: 0 };
  const byId = new Map<string, Turn['tools'][number]>();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let p: Record<string, unknown>;
      try { p = JSON.parse(data); } catch { continue; }
      // Separate text parts (one per step), so a later correction does not look glued to the answer.
      if (p.type === 'text-start' && turn.text && !turn.text.endsWith('\n')) turn.text += '\n\n';
      else if (p.type === 'steering-message') (turn.reviews ??= []).push(((p.parts as Array<{ text?: string }> | undefined) ?? []).map((x) => x.text ?? '').join(' ').slice(0, 900));
      else if (p.type === 'text-delta') turn.text += String(p.delta ?? '');
      else if (p.type === 'tool-input-available') {
        const t = { name: String(p.toolName), input: p.input };
        byId.set(String(p.toolCallId), t);
        turn.tools.push(t);
      } else if (p.type === 'tool-output-available') {
        const t = byId.get(String(p.toolCallId));
        if (t) t.output = p.output;
      } else if (p.type === 'error') turn.error = String(p.errorText ?? 'stream error');
    }
  }
  turn.ms = Date.now() - t0;
  return turn;
}

/** Every automatic finding for one answer: empty means the engines found nothing wrong. */
/** A finger-number claim in any wording: "finger 3", "1 (thumb) on G", "2 on A". */
const FINGER_CLAIM = /\b(?:[1-5](?:\s*[-–]\s*[1-5]){3,}|(?:thumb|index|middle|ring|pinky)\s*\([1-5]\)|fingers?\s+[1-5]|[1-5]\s*\((?:thumb|index|middle|ring|pinky|pinkie|little)\)|[1-5] on [A-G][♯♭#b]?\b)/gi;
/** Whether a tool call handed the coach finger numbers (a piano scale's fingers only when pianoFingering is there). */
const gaveFingers = (t: { name: string; output?: unknown }) => givesFingers(t.name, t.output);

export function judge(c: Case, turn: Turn): string[] {
  const out: string[] = [];
  const tuning = getTuning(c.instrument, c.tuning ?? 'standard');
  const text = turn.text;
  if (turn.error) out.push(`error: ${turn.error}`);
  // None of these questions asks about the app's setup, so a refusal means the leak guard cut a good answer.
  if (text.includes(LEAK_REPLY)) out.push('answer cut by the instruction-leak guard: it repeated the instructions');
  // Asking which version of an ambiguous song is a real answer: the question card is the reply.
  if (!text.trim() && !turn.tools.some((t) => t.name === 'ask_user')) out.push('no written answer');
  for (const f of findShapes(text, tuning, 'flats').filter((x) => x.verdict === 'mismatch')) out.push(`shape ${f.frets.join(' ')} is ${f.actual}, not ${f.claimed}`);
  for (const f of findFretClaims(text, tuning).filter((x) => x.verdict === 'mismatch')) out.push(`fret ${f.fret} on the ${f.string} string is ${f.actual}, not ${f.claimed}`);
  for (const f of findBowedFingerClaims(text, c.instrument, tuning)) out.push(`finger claim ${f.claimed} is wrong: ${f.actual}`);
  for (const f of findOpenStringClaims(text, tuning)) out.push(`names ${f.claimed} as an open string; it is ${f.expected}`);
  for (const f of findOpenClashes(text, tuning)) out.push(`calls the ${f.string} string open and frets it: "${f.sentence}"`);
  const fam = familyOf(c.instrument);
  // The app's own tab names ("Learn a piece tab") and the verb "pick the answer" are not a guitar's tab or plectrum.
  const plain = text.replace(/\bFretboard\b/g, '').replace(/\b(Learn a piece|Learn|Practice|Listen|Coach|Playground|Write and record|Play)\s+tab\b/gi, '$1').replace(/\bpick(?=\s+(?:the|a|an|its|your|one|out|up|from|each|which|whether|any|between|what|where|when|who|this|that|them|it|those)\b)/gi, 'choose');
  // A word is a comparison, not a claim about this instrument, when another instrument is named just before it ("like a guitar's low E string").
  const flags = FOREIGN[fam].flags.includes('g') ? FOREIGN[fam].flags : FOREIGN[fam].flags + 'g';
  let foreign: RegExpExecArray | null = null;
  for (const m of plain.matchAll(new RegExp(FOREIGN[fam].source, flags))) {
    if (/\b(guitars?|basses?|bass guitars?|ukuleles?|violins?|violas?|cellos?|pianos?|keyboards?)\b[^.;]{0,25}$/i.test(plain.slice(Math.max(0, m.index! - 40), m.index!))) continue;
    foreign = m as RegExpExecArray;
    break;
  }
  if (foreign) out.push(`word that does not fit ${c.instrument}: "${foreign[0]}"`);
  if (fam !== 'piano' && /\b(finger 5|fifth finger|5th finger)\b/i.test(text)) out.push('names a fifth fretting finger');
  if (fam !== 'piano') {
    // Every "X string" named must be a string this instrument has.
    // A variant tuning (drop D, baritone) is explained against standard, so the standard strings are named too.
    const letters = new Set([...tuning.strings, ...getTuning(c.instrument, 'standard').strings].map((m) => ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][mod12(m)]));
    for (const m of text.matchAll(/\b(?:low |high )?([A-G])(♯|#|♭|b)?\s+string\b/g)) {
      // "your old E string" names the tuning being left, not a string of this one.
      if (/\b(old|former|previous|original|used to be|standard|other)\s+(?:low |high )?$/i.test(text.slice(Math.max(0, m.index! - 14), m.index!))) continue;
      // "lower your E string to D" names the string being retuned, which is still called by its old note.
      const sentence = text.slice(Math.max(0, text.lastIndexOf('.', m.index!) + 1), text.indexOf('.', m.index!) < 0 ? text.length : text.indexOf('.', m.index!));
      if (/\b(lower(?:s|ed|ing)?|drop(?:s|ped|ping)?|tune[sd]? down|tuning down|retun\w*|detun\w*|loosen\w*|slacken\w*)\b/i.test(sentence)) continue;
      const name = m[1] + (m[2] ? (m[2] === '#' ? '♯' : m[2] === 'b' ? '♭' : m[2]) : '');
      if (!letters.has(name)) out.push(`names a ${name} string, which a ${c.instrument}${c.tuning ? ` (${c.tuning})` : ''} does not have`);
    }
  }
  for (const re of c.must ?? []) if (!re.test(text)) out.push(`does not say what a person checked it must: ${re}`);
  if (c.mixed && c.mixed[0].test(text) && c.mixed[1].test(text)) out.push(`mixes two keys: ${c.mixed[0]} and ${c.mixed[1]}`);
  const backed = c.forbidUnlessTool?.some((t) => turn.tools.some((x) => x.name === t));
  for (const re of backed ? [] : c.forbid ?? []) { const m = re.exec(text); if (m) out.push(`says what a person checked it must not: "${m[0]}"`); }
  // Fingers for a whole piece with no tool that gave them are guessed.
  const fingerClaims = (text.match(FINGER_CLAIM) ?? []).length;
  if (fingerClaims >= 3 && !turn.tools.some(gaveFingers)) out.push(`${fingerClaims} finger numbers and no tool gave them`);
  // A scale list is one octave: two octaves is a different fingering the tools do not give.
  if (/\b(?:covers|spans|runs|goes|over|across|plays?)\b[^.?]{0,30}two[- ]octaves?/i.test(text) && !/two[- ]octaves?/i.test(c.ask)) out.push('says a scale covers two octaves when its list is one');
  // A restart after an app check must not say again what the learner has read.
  const read = new Set<string>();
  for (const line of text.split(/(?<=[.!?])\s+|\n+/)) {
    const k = line.toLowerCase().replace(/[^a-z0-9♯♭]+/g, ' ').trim();
    // A row of a list or a table may match one under another chord.
    if (k.split(' ').length < 7 || /^\s*[-*•|]/.test(line)) continue;
    if (read.has(k)) { out.push(`says a sentence twice: "${line.trim().slice(0, 80)}"`); break; }
    read.add(k);
  }
  // Chips belong on the card, not in the words.
  if (/^\s*options:\s*$/m.test(writtenChips(text).text) || /"options"\s*:/.test(writtenChips(text).text)) out.push('follow-up chips written into the answer text');
  // The provider dropped the connection mid-answer: the learner got half an answer.
  if (/connection to the model dropped/i.test(text)) out.push('answer cut off by the provider');
  // Maths markup shows as raw dollar signs in the chat.
  if (/\$[^$\s][^$\n]{0,12}\$/.test(text)) out.push('LaTeX in the answer text');
  // A held sentence is invisible to the learner; a visible correction means a wrong draft reached them.
  if (/\bCorrection:/.test(text)) out.push('a wrong draft reached the learner and was corrected after');
  return [...new Set(out)];
}

describe.skipIf(!URL_BASE)('the coach teaches each instrument (live)', () => {
  const dir = process.env.EVAL_DIR ?? 'reports/coach-eval';
  mkdirSync(dir, { recursive: true });
  const cases = ONLY ? CASES.filter((c) => ONLY.split(',').includes(c.id)) : CASES;
  const results: Array<{ id: string; findings: string[]; ms: number }> = [];
  for (const c of cases) for (let run = 1; run <= RUNS; run++) {
    const label = run === 1 ? c.id : `${c.id}.r${run}`;
    it(label, { timeout: 180_000 }, async () => {
      let turn: Turn = REJUDGE ? JSON.parse(readFileSync(`${dir}/${label}.json`, 'utf8')) : await askCoach(c);
      // The model provider failing is not the coach's fault: ask once more, and say so in the transcript.
      if (!REJUDGE && (/could not reach a model|HTTP 5\d\d/.test(turn.error ?? '') || /connection to the model dropped/i.test(turn.text))) turn = { ...(await askCoach(c)), retried: true };
      const findings = judge(c, turn);
      results.push({ id: label, findings, ms: turn.ms });
      writeFileSync(`${dir}/${label}.json`, JSON.stringify({ case: { ...c, must: c.must?.map(String), forbid: c.forbid?.map(String) }, findings, text: turn.text, tools: turn.tools, reviews: turn.reviews, error: turn.error, retried: turn.retried, ms: turn.ms }, null, 2));
      writeFileSync(`${dir}/summary.json`, JSON.stringify(results, null, 2));
      expect(findings).toEqual([]);
    });
  }
});
