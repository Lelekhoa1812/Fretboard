/**
 * What the coach has learned about this learner, kept on their device and sent back with every turn so a
 * later answer (or a later session) can build on it: the goal, how long they can practise, what they have
 * played before, what trips them up, how they like to be taught, and the one assignment that is open.
 *
 * It is written only by the coach's remember_learner tool, from what the learner said. It is data, never
 * instructions, and it holds nothing the learner did not tell the coach.
 */
import { z } from 'zod';

const text = (n: number) => z.string().trim().min(1).max(n);

export const learnerPatchSchema = z.object({
  goal: text(160).optional().describe('What they want to be able to do, in their words, e.g. "play Wonderwall for my sister’s birthday in a month".'),
  minutesPerDay: z.number().int().min(5).max(240).optional().describe('How long they can practise on a normal day.'),
  background: text(120).optional().describe('What they have played or studied before, e.g. "played piano as a child, never any string instrument".'),
  struggle: text(100).optional().describe('One thing that trips them up now, e.g. "strings buzz on the F chord", "left-hand thumb creeps up the neck".'),
  resolved: text(100).optional().describe('A struggle from the list that they have now got past (repeat its words).'),
  preference: text(100).optional().describe('How they like to be taught, e.g. "wants the answer straight, then the reason", "prefers short steps".'),
  assignment: z
    .object({ task: text(160), criterion: text(120).optional().describe('What "done" looks like, e.g. "three clean changes in a row, twice a day".') })
    .optional()
    .describe('The practice task you have just set them.'),
  assignmentOutcome: z.enum(['done', 'partial', 'skipped']).optional().describe('How the open assignment went, when they report it.'),
});
export type LearnerPatch = z.infer<typeof learnerPatchSchema>;

export interface Learner {
  goal?: string;
  minutesPerDay?: number;
  background?: string;
  struggles: string[];
  preferences: string[];
  assignment?: { task: string; criterion?: string; setOn: number; outcome?: 'done' | 'partial' | 'skipped' };
  updated: number;
}

export const EMPTY_LEARNER: Learner = { struggles: [], preferences: [], updated: 0 };

const MAX_STRUGGLES = 5;
const MAX_PREFERENCES = 4;
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Adds what the coach just learned. Newer facts replace older ones; lists keep the most recent few. */
export function mergeLearner(prev: Learner, patch: LearnerPatch, now = Date.now()): Learner {
  const next: Learner = { ...prev, struggles: [...prev.struggles], preferences: [...prev.preferences] };
  if (patch.goal) next.goal = patch.goal;
  if (patch.minutesPerDay) next.minutesPerDay = patch.minutesPerDay;
  if (patch.background) next.background = patch.background;
  if (patch.resolved) next.struggles = next.struggles.filter((s) => !same(s, patch.resolved!) && !same(patch.resolved!, s.slice(0, patch.resolved!.length)));
  if (patch.struggle && !next.struggles.some((s) => same(s, patch.struggle!))) next.struggles = [...next.struggles, patch.struggle].slice(-MAX_STRUGGLES);
  if (patch.preference && !next.preferences.some((s) => same(s, patch.preference!))) next.preferences = [...next.preferences, patch.preference].slice(-MAX_PREFERENCES);
  if (patch.assignment) next.assignment = { task: patch.assignment.task, criterion: patch.assignment.criterion, setOn: now };
  else if (patch.assignmentOutcome && next.assignment) next.assignment = { ...next.assignment, outcome: patch.assignmentOutcome };
  next.updated = now;
  return next;
}

/** "today", "yesterday", "3 days ago": how long the open assignment has waited. */
export function ago(then: number, now = Date.now()): string {
  const days = Math.floor((now - then) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** The compact form sent with each coach turn, or undefined when nothing is known yet. */
export function learnerForCoach(l: Learner, now = Date.now()) {
  if (!l.goal && !l.minutesPerDay && !l.background && !l.struggles.length && !l.preferences.length && !l.assignment) return undefined;
  return {
    goal: l.goal,
    minutesPerDay: l.minutesPerDay,
    background: l.background,
    struggles: l.struggles.length ? l.struggles : undefined,
    preferences: l.preferences.length ? l.preferences : undefined,
    assignment: l.assignment ? { task: l.assignment.task, criterion: l.assignment.criterion, setOn: ago(l.assignment.setOn, now), outcome: l.assignment.outcome } : undefined,
  };
}

/** The schema the server uses to read the learner block of a request: trimmed, never rejected. */
const clip = (n: number) => z.string().transform((s) => s.slice(0, n));
export const learnerContextSchema = z.object({
  goal: clip(160).optional(),
  minutesPerDay: z.number().int().min(0).max(1440).optional(),
  background: clip(120).optional(),
  struggles: z.array(clip(100)).transform((a) => a.slice(0, MAX_STRUGGLES)).optional(),
  preferences: z.array(clip(100)).transform((a) => a.slice(0, MAX_PREFERENCES)).optional(),
  assignment: z.object({ task: clip(160), criterion: clip(120).optional(), setOn: clip(30).optional(), outcome: z.enum(['done', 'partial', 'skipped']).optional() }).optional(),
});
