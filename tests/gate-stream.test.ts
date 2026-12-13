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
});
