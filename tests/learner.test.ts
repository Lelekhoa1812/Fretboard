import { describe, expect, it } from 'vitest';
import { EMPTY_LEARNER, ago, learnerForCoach, learnerPatchSchema, mergeLearner } from '@/lib/coach/learner';
import { workspaceSchema } from '@/lib/agent/context';
import { buildTools } from '@/lib/agent/tools';
import { buildInstructions } from '@/lib/agent/instructions';

const DAY = 86_400_000;

describe('what the coach keeps about a learner', () => {
  it('adds what is said and replaces what changed', () => {
    let l = mergeLearner(EMPTY_LEARNER, { goal: 'play Wonderwall for my sister', minutesPerDay: 20 }, 1000);
    l = mergeLearner(l, { struggle: 'strings buzz on the F chord' }, 2000);
    l = mergeLearner(l, { goal: 'play Wonderwall by March' }, 3000);
    expect(l.goal).toBe('play Wonderwall by March');
    expect(l.minutesPerDay).toBe(20);
    expect(l.struggles).toEqual(['strings buzz on the F chord']);
    expect(l.updated).toBe(3000);
  });

  it('does not repeat a struggle written in other case or punctuation, and drops one that is resolved', () => {
    let l = mergeLearner(EMPTY_LEARNER, { struggle: 'Strings buzz on the F chord' });
    l = mergeLearner(l, { struggle: 'strings buzz on the f chord.' });
    expect(l.struggles).toHaveLength(1);
    l = mergeLearner(l, { struggle: 'thumb creeps up the neck' });
    l = mergeLearner(l, { resolved: 'strings buzz on the F chord' });
    expect(l.struggles).toEqual(['thumb creeps up the neck']);
  });

  it('keeps only the most recent few struggles and preferences', () => {
    let l = EMPTY_LEARNER;
    for (let i = 0; i < 9; i++) l = mergeLearner(l, { struggle: `problem ${i}`, preference: `way ${i}` });
    expect(l.struggles).toEqual(['problem 4', 'problem 5', 'problem 6', 'problem 7', 'problem 8']);
    expect(l.preferences).toHaveLength(4);
    expect(l.preferences.at(-1)).toBe('way 8');
  });

  it('opens an assignment, then records how it went without losing it', () => {
    let l = mergeLearner(EMPTY_LEARNER, { assignment: { task: 'G to Em, one minute, twice a day', criterion: '30 clean changes a minute' } }, 10 * DAY);
    expect(l.assignment?.setOn).toBe(10 * DAY);
    l = mergeLearner(l, { assignmentOutcome: 'partial' }, 12 * DAY);
    expect(l.assignment).toMatchObject({ task: 'G to Em, one minute, twice a day', outcome: 'partial' });
    // An outcome with nothing open changes nothing.
    expect(mergeLearner(EMPTY_LEARNER, { assignmentOutcome: 'done' }).assignment).toBeUndefined();
  });

  it('tells the coach how long ago the task was set, and nothing when nothing is known', () => {
    expect(learnerForCoach(EMPTY_LEARNER)).toBeUndefined();
    const l = mergeLearner(EMPTY_LEARNER, { assignment: { task: 'open strings, slow bows' } }, 0);
    expect(learnerForCoach(l, 2 * DAY + 5)?.assignment?.setOn).toBe('2 days ago');
    expect(ago(0, 100)).toBe('today');
    expect(ago(0, DAY + 1)).toBe('yesterday');
  });

  it('refuses a note that is empty or far too long, and accepts a request whose learner block is over-long by trimming it', () => {
    expect(learnerPatchSchema.safeParse({ goal: '' }).success).toBe(false);
    expect(learnerPatchSchema.safeParse({ goal: 'x'.repeat(161) }).success).toBe(false);
    const ws = workspaceSchema.parse({ learner: { goal: 'g'.repeat(400), struggles: Array.from({ length: 9 }, (_, i) => `s${i}`) } });
    expect(ws.learner?.goal).toHaveLength(160);
    expect(ws.learner?.struggles).toHaveLength(5);
  });
});

describe('the coach is given the means to remember and the way to use it', () => {
  it('has a remember_learner tool that returns what it was given as applied', async () => {
    const tools = buildTools(workspaceSchema.parse({})) as unknown as Record<string, { execute: (i: unknown, o: unknown) => Promise<Record<string, unknown>> }>;
    const out = await tools.remember_learner.execute({ goal: 'learn jazz chords', minutesPerDay: 30 }, {});
    expect(out).toEqual({ applied: true, goal: 'learn jazz chords', minutesPerDay: 30 });
  });

  it('teaches the conversation habits in its instructions', () => {
    const t = buildInstructions();
    for (const re of [/\blearner" block/, /remember_learner/, /never the last explanation again|never gets the last explanation again/, /transfer task/, /how it went/, /at most one question/]) expect(t).toMatch(re);
  });
});
