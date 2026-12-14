import { describe, expect, it } from 'vitest';
import { findIssue, gateGuard, type Gate } from '@/lib/agent/guards';
import { workspaceSchema } from '@/lib/agent/context';

// Runs a sequence of stream parts through the gate and returns what it held, and what it let out.
async function runGate(parts: unknown[], gate: Gate) {
  const transform = (gateGuard(gate) as unknown as (o: unknown) => TransformStream<unknown, unknown>)({} as never);
  const src = new ReadableStream<unknown>({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });
  const out: unknown[] = [];
  const reader = src.pipeThrough(transform).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    out.push(value);
  }
  return out;
}

function gateFor(instrument: 'viola' | 'piano' | 'violin' | 'cello', held: Array<{ problem: string; held: string }>, called: string[] = []): Gate {
  const ws = workspaceSchema.parse({ instrument, tuning: 'standard' });
  return {
    active: () => true,
    check: (draft, final) => findIssue({ text: draft, called, fromMemory: false, noFingering: false, gaveFingers: false, numerals: [], urls: [], sourcedRights: false }, ws, final),
    onIssue: (issue, text) => {
      held.push({ problem: issue.problem, held: text });
    },
  };
}

describe('the gate reads the last sentence of an answer', () => {
  it('holds a promise that is the final sentence after a tool step', async () => {
    const held: Array<{ problem: string; held: string }> = [];
    const text = "The app has the piece in its library. I'll look up the exact notes on the viola's C string in first position and compare with violin.";
    await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text },
        { type: 'text-end', id: 't' },
        { type: 'finish-step' },
      ],
      gateFor('viola', held, ['read_staff']),
    );
    expect(held).toHaveLength(1);
    expect(held[0].problem).toMatch(/ends on a promise/);
  });
  it('holds a promise written before a tool call in the same step', async () => {
    const held: Array<{ problem: string; held: string }> = [];
    await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: "The Chaconne is in the library. I'll find the opening bars and show you them" },
        { type: 'text-end', id: 't' },
        { type: 'tool-call', toolCallId: 'x', toolName: 'show_tab', input: {} },
        { type: 'finish-step' },
      ],
      gateFor('viola', held, ['find_piece']),
    );
    expect(held).toHaveLength(1);
    expect(held[0].problem).toMatch(/ends on a promise/);
  });
  it('judges a sentence that waits for the whole answer when the answer continues after a tool step', async () => {
    const held: Array<{ problem: string; held: string }> = [];
    await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: 'Shift to third position on the D string.' },
        { type: 'text-end', id: 't' },
        { type: 'tool-call', toolCallId: 'x', toolName: 'show_tab', input: {} },
        { type: 'finish-step' },
        { type: 'start-step' },
        { type: 'text-start', id: 'u' },
        { type: 'text-delta', id: 'u', text: 'The app checks first position only, and a teacher can show the shifts.' },
        { type: 'text-end', id: 'u' },
        { type: 'finish-step' },
      ],
      gateFor('violin', held, ['show_tab']),
    );
    expect(held).toHaveLength(0);
  });

  it('adds the disclosure line after a final bowed answer that lacks it, with no correction note', async () => {
    const held: Array<{ problem: string; held: string }> = [];
    const out = await runGate(
      [
        { type: 'text-start', id: 'u' },
        { type: 'text-delta', id: 'u', text: 'Shift to third position on the D string.' },
        { type: 'text-end', id: 'u' },
        { type: 'finish-step' },
      ],
      gateFor('violin', held, []),
    );
    // The only issue is the disclosure, which the coach records without a note.
    expect(held.every((h) => /first position only/.test(h.problem))).toBe(true);
    const shown = out.filter((p) => (p as { type: string }).type === 'text-delta').map((p) => (p as { text: string }).text).join('');
    expect(shown).toMatch(/Shift to third position on the D string\.\n\nThe app checks first position only/);
    expect(shown).not.toMatch(/Correction:|App check/);
  });
});

describe('a step that carries on does not repeat what the user already read', () => {
  const open: Gate = { active: () => true, check: () => null, onIssue: () => {} };
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');

  it('drops the leading sentences a later step starts over with', async () => {
    const out = await runGate([...step("The app's library doesn't have that Sarabande. Thumb position uses the side of the thumb. "), ...step("The app's library doesn't have that Sarabande. These fingers are not checked, so confirm them with a teacher.")], open);
    const text = said(out);
    expect(text.match(/library doesn't have that Sarabande/g)).toHaveLength(1);
    expect(text).toContain('confirm them with a teacher');
  });
  it('keeps a short sentence that happens to repeat', async () => {
    const out = await runGate([...step('Yes. Keep the thumb relaxed on the strings. '), ...step('Yes. Now play it slowly.')], open);
    expect(said(out).match(/Yes\./g)).toHaveLength(2);
  });
  it('keeps a repeat that comes after new words', async () => {
    const out = await runGate([...step('Keep the thumb relaxed on the strings. '), ...step('Start slowly. Keep the thumb relaxed on the strings.')], open);
    expect(said(out).match(/Keep the thumb relaxed on the strings\./g)).toHaveLength(2);
  });
});
