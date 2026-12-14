import { describe, expect, it } from 'vitest';
import { findIssue, gateGuard, LEFT_OUT, stopNote, type Gate, type Issue } from '../lib/agent/guards';
import { workspaceSchema } from '../lib/agent/context';

type Part = { type: string; [k: string]: unknown };

/** Runs parts through the gate and returns what the user would be sent, plus what the gate reported. */
async function run(parts: Part[], gate: Gate): Promise<{ out: Part[]; text: string }> {
  const t = gateGuard(gate)({ tools: {}, stopStream: () => {} } as never) as TransformStream<Part, Part>;
  const out: Part[] = [];
  const writer = t.writable.getWriter();
  const reader = t.readable.getReader();
  const reading = (async () => { for (;;) { const r = await reader.read(); if (r.done) break; out.push(r.value); } })();
  for (const p of parts) await writer.write(p);
  await writer.close();
  await reading;
  return { out, text: out.filter((p) => p.type === 'text-delta').map((p) => p.text).join('') };
}

const words = (id: string, ...chunks: string[]): Part[] => [{ type: 'text-start', id }, ...chunks.map((text) => ({ type: 'text-delta', id, text })), { type: 'text-end', id }];
const step = (...inner: Part[]): Part[] => [{ type: 'start-step' }, ...inner, { type: 'finish-step' }];

const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
const make = (over: Partial<{ called: string[]; gaveFingers: boolean; fromMemory: boolean; said: string }> = {}) => {
  const issues: Array<{ issue: Issue; held: string }> = [];
  let reviewed = false;
  const gate: Gate = {
    active: () => !reviewed,
    check: (draft, final) => findIssue({ text: (over.said ?? '') + draft, called: over.called ?? [], gaveFingers: over.gaveFingers ?? true, fromMemory: over.fromMemory }, ws, final),
    onIssue: (issue, held) => { reviewed = true; issues.push({ issue, held }); },
  };
  return { gate, issues };
};

describe('gateGuard reads an answer a sentence ahead of the user', () => {
  it('sends a clean answer whole, with its start and end', async () => {
    const { gate, issues } = make();
    const { out, text } = await run(step(...words('a', 'A violin has four strings. ', 'They are tuned in fifths.')), gate);
    expect(text).toBe('A violin has four strings. They are tuned in fifths.');
    expect(issues).toEqual([]);
    expect(out.map((p) => p.type)).toEqual(['start-step', 'text-start', 'text-delta', 'text-delta', 'text-end', 'finish-step']);
  });

  it('holds the first wrong sentence and everything after it, and reports it once', async () => {
    const { gate, issues } = make();
    const { text } = await run(step(...words('a', 'Start on the open A string. ', 'Then play the 12th fret of the E string. ', 'Finish on the open E.')), gate);
    expect(text).toBe('Start on the open A string.');
    expect(issues).toHaveLength(1);
    expect(issues[0].issue.problem).toMatch(/no frets/);
    expect(issues[0].held).toMatch(/12th fret/);
    expect(stopNote(issues[0].issue, issues[0].held)).toMatch(/stopped before this sentence[\s\S]*12th fret[\s\S]*carry on/i);
  });

  it('finds a wrong claim that arrives split across deltas', async () => {
    const { gate, issues } = make();
    const { text } = await run(step(...words('a', 'Nice. Then pre', 'ss the 12', 'th fret of the E string', '. And relax.')), gate);
    expect(text).toBe('Nice.');
    expect(issues).toHaveLength(1);
  });

  it('judges an unterminated last sentence when the step ends', async () => {
    const { gate, issues } = make();
    const { text } = await run(step(...words('a', 'Good start. Now try the 12th fret of the E string')), gate);
    expect(text).toBe('Good start.');
    expect(issues).toHaveLength(1);
  });

  it('holds a "it is on your fretboard" claim to the end of the step, then judges it', async () => {
    const a = make();
    const sent = await run(step(...words('a', 'Here is the shape. ', 'I have put it on your fretboard. ', 'Try it slowly.')), a.gate);
    expect(sent.text).toBe('Here is the shape.');
    expect(a.issues[0].issue.problem).toMatch(/no display tool/);
    // The same words are fine when the step goes on to call a display tool.
    const b = make();
    const withTool = await run(step(...words('a', 'Here is the shape. ', 'I have put it on your fretboard. '), { type: 'tool-call', toolName: 'show_on_fretboard' }), b.gate);
    expect(withTool.text).toBe('Here is the shape. I have put it on your fretboard. ');
    expect(b.issues).toEqual([]);
  });

  it('does not judge a lead-in before a tool call as the answer', async () => {
    const { gate, issues } = make();
    const { text, out } = await run(step(...words('a', 'Let me check A, D and G for you.'), { type: 'tool-call', toolName: 'lookup_chord' }), gate);
    expect(text).toBe('Let me check A, D and G for you.');
    expect(issues).toEqual([]);
    // A lead-in that names notes waits for the whole answer, so it may follow the tool step; it is still not held.
    expect(out.some((p) => p.type === 'tool-call')).toBe(true);
  });

  it('flags note facts with no tool only once the step ends, and holds them until then', async () => {
    const { gate, issues } = make({ called: [] });
    const { text } = await run(step(...words('a', 'A major is A, C♯ and E. ', 'Add the D to get D major, which has D, F♯ and A.')), gate);
    expect(issues).toHaveLength(1);
    expect(issues[0].issue.problem).toMatch(/without checking them with a tool/);
    expect(text).not.toMatch(/F♯/);
  });

  it('adds a missing line for a card from memory without holding any words', async () => {
    const { gate, issues } = make({ fromMemory: true });
    const { text } = await run(step(...words('a', 'Here is the melody. ', 'Play it slowly.')), gate);
    expect(text).toBe('Here is the melody. Play it slowly.');
    expect(issues).toHaveLength(1);
    expect(issues[0].issue.mode).toBe('add');
  });

  it('leaves out what still fails once the reviews are spent, says so once, and asks nothing more of the model', async () => {
    const { gate, issues } = make();
    const first = await run(step(...words('a', 'Press the 12th fret of the E string. ')), gate);
    expect(first.text).toBe('');
    expect(issues).toHaveLength(1);
    // One answer, two steps: the line for what was left out is said once, however many sentences go.
    const second = await run([...step(...words('b', 'A violin has four strings. ', 'Take the 12th fret back. ', 'Use finger two.')), ...step(...words('c', 'Take the 12th fret back. '))], gate);
    expect(second.text).toBe(`A violin has four strings.\n\n${LEFT_OUT}`);
    expect(issues).toHaveLength(1);
  });

  it('still lets a clean answer through once the reviews are spent', async () => {
    const { gate, issues } = make();
    await run(step(...words('a', 'Press the 12th fret of the E string. ')), gate);
    const second = await run(step(...words('b', 'A violin has four strings. They are tuned in fifths.')), gate);
    expect(second.text).toBe('A violin has four strings. They are tuned in fifths.');
    expect(issues).toHaveLength(1);
  });

  it('does not end a sentence at "No." before a number, or at an abbreviation', async () => {
    const seen: string[] = [];
    const gate: Gate = { active: () => true, check: (d) => { seen.push(d); return null; }, onIssue: () => {} };
    const { text } = await run(step(...words('a', 'The Sarabande from Suite No', '.', ' ', '1 is slow, e.g. in the ', 'opening. Play it gently.')), gate);
    expect(text).toBe('The Sarabande from Suite No. 1 is slow, e.g. in the opening. Play it gently.');
    expect(seen.some((d) => /No\.\s*$/.test(d) || /e\.g\.\s*$/.test(d))).toBe(false);
  });

  it('still ends a sentence at "No." when no number follows', async () => {
    const seen: string[] = [];
    const gate: Gate = { active: () => true, check: (d) => { seen.push(d); return null; }, onIssue: () => {} };
    await run(step(...words('a', 'Is it hard? No. It is slow.')), gate);
    expect(seen.some((d) => d.endsWith('No.'))).toBe(true);
  });

  it('counts the words said in earlier steps', async () => {
    const { gate, issues } = make({ said: 'On a violin, press the 12th fret' });
    await run(step(...words('a', ' of the E string. Done.')), gate);
    expect(issues).toHaveLength(1);
  });

  it('releases held words when the stream errors, so a dropped connection keeps what was said', async () => {
    const { gate } = make();
    const { text, out } = await run([{ type: 'start-step' }, { type: 'text-start', id: 'a' }, { type: 'text-delta', id: 'a', text: 'Half an answer that never' }, { type: 'error', error: 'dropped' }], gate);
    expect(text).toBe('Half an answer that never');
    expect(out.map((p) => p.type)).toEqual(['start-step', 'text-start', 'text-delta', 'text-end', 'error']);
  });
});

describe('stopNote', () => {
  it('asks the model to carry on, and never to write a correction line', () => {
    const issue: Issue = { mode: 'stop', problem: 'A violin has no frets.', says: 'names the note and finger', tools: 'Check with fretboard_notes.' };
    const note = stopNote(issue, 'Press the 12th fret.');
    expect(note).toMatch(/Press the 12th fret/);
    expect(note).toMatch(/carry on from where it stopped/i);
    expect(note).toMatch(/never write "Correction"/);
    expect(note).not.toMatch(/Write one short correction line/);
  });
  it('falls back to a correction line when nothing was held or the finding only adds a line', () => {
    expect(stopNote({ mode: 'stop', problem: 'p', says: 's' }, '')).toMatch(/correction line/);
    expect(stopNote({ mode: 'add', problem: 'p', says: 's' }, 'x')).toMatch(/correction line/);
  });
});
