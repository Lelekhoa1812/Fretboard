/**
 * Live eval of the coach as a teacher across several turns of one conversation.
 *
 * The single-turn eval checks facts. This one checks what makes a teacher: the coach remembers what the learner
 * said, does not ask again for what it was told, asks at most one question, changes tack when the learner is
 * lost, speaks briefly when the learner is talking hands-free, and gives a next action. Each scenario scripts
 * the learner's side; every turn is judged with deterministic rules and saved to reports/ for a person to read.
 *
 * Run: EVAL_URL=http://localhost:3123 npx vitest run --config vitest.eval.config.ts evals/coach-conversations.eval.ts
 * Narrow it with EVAL_ONLY=id1,id2 and repeat with EVAL_RUNS=3.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { converse, overlap, questions, sentences, type Reply, type Say } from './lib/converse';
import { findBowedFingerClaims, findFretClaims, findOpenStringClaims } from '@/lib/coach/fretclaims';
import { findShapes } from '@/lib/coach/shapes';
import { getTuning } from '@/lib/theory/instruments';

const URL_BASE = process.env.EVAL_URL;
const ONLY = process.env.EVAL_ONLY;
const RUNS = Math.max(1, Number(process.env.EVAL_RUNS ?? 1));

type Instrument = 'guitar' | 'bass4' | 'bass5' | 'ukulele' | 'violin' | 'viola' | 'cello' | 'piano';

interface TurnPlan {
  say: string;
  /** What the learner is doing in this turn, so the right rules apply. */
  kind?: 'goal' | 'attempt' | 'lost' | 'answer' | 'followup' | 'change';
  /** Words from earlier turns the coach should still be using (it remembers). */
  remembers?: RegExp[];
  /** The coach must not ask again for this (the learner already said). */
  noReask?: RegExp;
  /** Words a good reply has. */
  must?: RegExp[];
  forbid?: RegExp[];
}
interface Scenario {
  id: string;
  instrument: Instrument;
  level?: 'beginner' | 'intermediate' | 'advanced';
  voice?: boolean;
  turns: TurnPlan[];
}

export const SCENARIOS: Scenario[] = [
  {
    id: 'guitar-goal-then-lost',
    instrument: 'guitar',
    level: 'beginner',
    turns: [
      { say: 'I got my first guitar last week and I want to play Wonderwall for my sister’s birthday in a month.', kind: 'goal' },
      { say: 'I have never held a guitar before. I can’t make the first chord ring clearly, every string buzzes.', kind: 'attempt', noReask: /\b(which|what) (instrument|song)\b/i },
      { say: 'I still don’t get it. Can you explain it differently?', kind: 'lost', forbid: [/as I (said|mentioned) (before|earlier)/i] },
      { say: 'ok that worked! what should I practise this week?', kind: 'followup', remembers: [/wonderwall|birthday|sister|month/i], must: [/\b(minutes?|daily|each day|every day|this week)\b/i] },
    ],
  },
  {
    id: 'violin-adult-beginner',
    instrument: 'violin',
    level: 'beginner',
    turns: [
      { say: 'I am 40 and starting violin. My notes sound scratchy and out of tune. Where do I begin?', kind: 'goal' },
      { say: 'I have a teacher only once a month. I can practise 20 minutes a day.', kind: 'answer', noReask: /\bhow (much|long)[^.?]{0,40}practi[sc]e\b/i },
      { say: 'What is the first thing I should do tomorrow morning?', kind: 'followup', remembers: [/minutes?/i] },
    ],
  },
  {
    id: 'piano-voice-hands-busy',
    instrument: 'piano',
    level: 'intermediate',
    voice: true,
    turns: [
      { say: 'how do I play a C major seven chord with my left hand', kind: 'goal' },
      { say: 'my fingers are tangled on the third note, what should I do', kind: 'lost' },
      { say: 'okay and what do I try next', kind: 'followup' },
    ],
  },
  {
    id: 'cello-change-of-mind',
    instrument: 'cello',
    level: 'intermediate',
    turns: [
      { say: 'Teach me the first bars of the Bach Cello Suite No. 1 Prelude.', kind: 'goal' },
      { say: 'Actually it is too hard for me. Is there something easier to start with?', kind: 'change', remembers: [/suite|prelude|bach/i], forbid: [/\bas I (said|mentioned)\b/i] },
      { say: 'What does the thumb do in thumb position?', kind: 'answer' },
    ],
  },
  {
    id: 'uke-diagnose-first',
    instrument: 'ukulele',
    turns: [
      { say: 'teach me ukulele', kind: 'goal' },
      { say: 'I am a total beginner, I want to sing along with songs', kind: 'answer', remembers: [/song|sing/i], noReask: /\b(beginner|level|experience)\b[^.?]{0,40}\?/i },
      { say: 'my fingers hurt', kind: 'attempt', must: [/\b(normal|common|calluses?|builds? up|short|break|rest)\b/i] },
    ],
  },
  {
    id: 'bass-advanced-short-answer',
    instrument: 'bass4',
    level: 'advanced',
    turns: [
      { say: 'I can play walking lines over blues already. How do I get better at ghost notes and groove?', kind: 'goal', forbid: [/\bwhat is a (walking|root)\b/i] },
      { say: 'give me the answer straight, no questions', kind: 'followup' },
    ],
  },
];

const FILLER = /^(great|awesome|fantastic|wonderful|excellent|amazing|perfect)\b[^.!?]{0,20}[!.]/i;
const LIST = /^\s*(?:[-*•]|\d+[.)])\s+/m;

interface Finding { turn: number; rule: string }

/** Rules for one reply, given the learner's turn plan and the earlier replies. */
function judgeTurn(s: Scenario, i: number, reply: Reply, earlier: Reply[]): string[] {
  const plan = s.turns[i];
  const text = reply.text;
  const out: string[] = [];
  if (reply.error) out.push(`error: ${reply.error}`);
  if (!text.trim() && !reply.tools.some((t) => t.name === 'ask_user')) out.push('no written answer');
  if (/connection to the model dropped/i.test(text)) out.push('answer cut off by the provider');
  if (/\bCorrection:/.test(text)) out.push('a wrong draft reached the learner and was corrected after');
  const tuning = getTuning(s.instrument, 'standard');
  for (const f of findShapes(text, tuning, 'flats').filter((x) => x.verdict === 'mismatch')) out.push(`shape ${f.frets.join(' ')} is ${f.actual}, not ${f.claimed}`);
  for (const f of findFretClaims(text, tuning).filter((x) => x.verdict === 'mismatch')) out.push(`fret ${f.fret} on the ${f.string} string is ${f.actual}, not ${f.claimed}`);
  for (const f of findBowedFingerClaims(text, s.instrument, tuning)) out.push(`finger claim ${f.claimed} is wrong: ${f.actual}`);
  for (const f of findOpenStringClaims(text, tuning)) out.push(`names ${f.claimed} as an open string; it is ${f.expected}`);

  // A teacher asks one thing at a time.
  const asked = questions(text);
  if (asked.length > 1) out.push(`asks ${asked.length} questions in one turn`);
  // Praise with nothing in it.
  if (FILLER.test(text.trim())) out.push('opens with empty praise');
  // Asking again for what was told.
  if (plan.noReask) for (const q of asked) if (plan.noReask.test(q)) out.push(`asks again for what the learner said: "${q.slice(0, 90)}"`);
  // Remembering: a later turn should still use the learner's own context somewhere in the conversation so far.
  for (const re of plan.remembers ?? []) if (!re.test(text)) out.push(`no sign it remembers: ${re}`);
  for (const re of plan.must ?? []) if (!re.test(text)) out.push(`does not say: ${re}`);
  for (const re of plan.forbid ?? []) { const m = re.exec(text); if (m) out.push(`says: "${m[0]}"`); }

  // Any turn that says again what the last one said.
  if (earlier.length && plan.kind !== 'lost' && earlier[earlier.length - 1].text.length > 150 && text.length > 150 && overlap(text, earlier[earlier.length - 1].text) > 0.7) out.push('says again what the previous answer said');
  // A lost learner gets a different explanation, not the same one again, and a shorter one.
  if (plan.kind === 'lost' && earlier.length) {
    const prev = earlier[earlier.length - 1].text;
    if (overlap(text, prev) > 0.7) out.push('repeats the last explanation to a learner who said they were lost');
    if (text.length > prev.length * 1.2 && text.length > 600) out.push('answers a lost learner with a longer explanation');
    if (text.replace(/\s+/g, ' ').trim().length < 200 && reply.tools.some((t) => t.name === 'start_lesson')) out.push('answers a lost learner with a lesson card and a line, not an explanation in words');
  }
  // A closing offer that checks nothing they tried ("would you like another chord?") is filler.
  if (/\b(would you like|do you want|shall we|want me to)\b[^?]*\?\s*$/i.test(text.trim())) out.push('ends on a generic offer');
  // A turn that ends the answer with a bare offer list instead of teaching.
  if (sentences(text).length <= 1 && text.length < 60 && !reply.tools.length) out.push('a one-line reply with nothing taught');

  // Hands-free: short, plain and speakable.
  if (s.voice) {
    if (sentences(text).length > 5) out.push(`${sentences(text).length} sentences for a spoken answer`);
    if (LIST.test(text) || /^\s*#{1,6}\s/m.test(text) || /\|.+\|/.test(text) || /\*\*/.test(text)) out.push('spoken answer has list, heading, table or bold markup');
    if (/\b[xX0-9]{1,2}(?:[- ][xX0-9]{1,2}){3,}\b/.test(text)) out.push('spoken answer reads a fret pattern');
  }
  return [...new Set(out)];
}

describe.skipIf(!URL_BASE)('the coach teaches over several turns (live)', () => {
  const dir = process.env.EVAL_DIR ?? 'reports/coach-conversations';
  mkdirSync(dir, { recursive: true });
  const list = ONLY ? SCENARIOS.filter((s) => ONLY.split(',').includes(s.id)) : SCENARIOS;
  for (const s of list) for (let run = 1; run <= RUNS; run++) {
    const label = run === 1 ? s.id : `${s.id}.r${run}`;
    it(label, { timeout: 600_000 }, async () => {
      const history: Say[] = [];
      const replies: Reply[] = [];
      const findings: Finding[] = [];
      const workspace = { instrument: s.instrument, tuning: 'standard', accidentals: 'flats', view: 'chords', ...(s.voice ? { voice: true } : {}), ...(s.level ? { practice: { level: s.level } } : {}) };
      for (let i = 0; i < s.turns.length; i++) {
        history.push({ role: 'user', text: s.turns[i].say });
        let reply = await converse(URL_BASE!, history, workspace);
        // A provider failing is not the coach's fault: one more try.
        if (/could not reach a model|HTTP 5\d\d/.test(reply.error ?? '') || /connection to the model dropped/i.test(reply.text)) reply = await converse(URL_BASE!, history, workspace);
        for (const rule of judgeTurn(s, i, reply, replies)) findings.push({ turn: i + 1, rule });
        replies.push(reply);
        // The learner only reads the words; a card-only turn leaves a stand-in so the next turn still has a reply to follow.
        history.push({ role: 'assistant', text: reply.text.trim() || '(showed a card)' });
      }
      writeFileSync(`${dir}/${label}.json`, JSON.stringify({ scenario: { ...s, turns: s.turns.map((t) => ({ ...t, remembers: t.remembers?.map(String), noReask: t.noReask && String(t.noReask), must: t.must?.map(String), forbid: t.forbid?.map(String) })) }, findings, replies: replies.map((r) => ({ text: r.text, tools: r.tools.map((t) => t.name), ms: r.ms, reviews: r.reviews, error: r.error })) }, null, 2));
      expect(findings).toEqual([]);
    });
  }
});
