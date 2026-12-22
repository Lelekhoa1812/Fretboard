import { describe, expect, it } from 'vitest';
import { findIssue, gateGuard, LEFT_OUT, type Gate } from '@/lib/agent/guards';
import { workspaceSchema } from '@/lib/agent/context';

// Runs a sequence of stream parts through the gate and returns what it held, and what it let out.
async function runGate(parts: unknown[], gate: Gate, opts: { buffer?: boolean } = {}) {
  const transform = (gateGuard(gate, opts) as unknown as (o: unknown) => TransformStream<unknown, unknown>)({} as never);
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
  // It used to be sent back for a correction, which cost the learner a whole extra model call for a lookup that was already running.
  it('leaves out a promise the tool call in the same step keeps, with no correction', async () => {
    const held: Array<{ problem: string; held: string }> = [];
    const out = await runGate(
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
    expect(held).toHaveLength(0);
    const text = (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
    expect(text.trim()).toBe('The Chaconne is in the library.');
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
  it('drops a restart sentence that differs from the one read only in its closing words and punctuation', async () => {
    const out = await runGate([...step("The app's library has Paganini's Caprice No. 24 (id: 2000). Open the card to see its notes. "), ...step("The app's library has Paganini's Caprice No. 24. Open the card to see its notes. Then teach the first position.")], open);
    const text = said(out);
    expect(text.match(/Open the card to see its notes/g)).toHaveLength(1);
    expect(text).toContain('Then teach the first position.');
  });
  it('keeps a short sentence that happens to repeat', async () => {
    const out = await runGate([...step('Yes. Keep the thumb relaxed on the strings. '), ...step('Yes. Now play it slowly.')], open);
    expect(said(out).match(/Yes\./g)).toHaveLength(2);
  });
  // Kept until a live answer reworded its opening and then said everything else again, word for word.
  it('drops a sentence said again word for word after new words, and keeps the new words', async () => {
    const out = await runGate([...step('Keep the thumb relaxed on the strings. '), ...step('Start slowly. Keep the thumb relaxed on the strings.')], open);
    expect(said(out).match(/Keep the thumb relaxed on the strings\./g)).toHaveLength(1);
    expect(said(out)).toContain('Start slowly.');
  });
});

describe('a restart that begins with a space after bold markup', () => {
  const open: Gate = { active: () => true, check: () => null, onIssue: () => {} };
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  it('drops the restarted sentence even when it starts with a space and bold text', async () => {
    const out = await runGate([...step('The Chaconne is in the library. Once you tap **Learn** on the card, it will show you the exact notes.'), ...step(' Once you tap **Learn** on the card, it will show you the exact notes. The first phrase goes down.')], open);
    const text = said(out);
    expect(text.match(/it will show you the exact notes/g)).toHaveLength(1);
    expect(text).toContain('The first phrase goes down.');
  });
});

describe('a restart after a stop does not repeat what was read', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('shows the read part once when the second step starts over after a stopped sentence', async () => {
    const gate: Gate = {
      active: () => true,
      check: (draft, final) => (/fingers 1-2-3-4/.test(draft) ? { mode: 'stop', problem: 'x', says: 'y' } : null),
      onIssue: () => {},
    };
    const out = await runGate([
      ...step('The Chaconne is in the library. Tap Learn on the card to see the exact notes. '),
      ...step('The first phrase uses fingers 1-2-3-4 on the G string. '),
      ...step(' The Chaconne is in the library. Tap Learn on the card to see the exact notes. The app checks first position only.'),
    ], gate);
    const text = said(out);
    expect(text.match(/Tap Learn on the card to see the exact notes/g)).toHaveLength(1);
  });
});

describe('a restart after a deferred sentence does not repeat it', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('shows a sentence once when the first step defers it and the second step restarts it', async () => {
    const gate: Gate = { active: () => true, check: (draft, final) => (!final && /Learn/.test(draft) ? 'defer' : null), onIssue: () => {} };
    const out = await runGate([
      ...step('The library has the piece. Once you tap **Learn** on the card, it shows the notes. '),
      ...step(' Once you tap **Learn** on the card, it shows the notes. Next, the first phrase goes down.'),
    ], gate);
    expect(said(out).match(/it shows the notes/g)).toHaveLength(1);
    expect(said(out)).toContain('Next, the first phrase goes down.');
  });
});

describe('a restart after a stopped step does not repeat the read part', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('keeps the read sentences and headings once across a stop and a restart', async () => {
    let stopped = false;
    const gate: Gate = {
      active: () => true,
      check: (draft) => {
        if (!stopped && /down-bow/.test(draft)) { stopped = true; return { mode: 'stop', problem: 'x', says: 'y' }; }
        return null;
      },
      onIssue: () => {},
    };
    const out = await runGate([
      ...step('The library has the piece. Once you tap **Learn** on that card, it shows the notes. \n\n**General approach for the opening:**\n\nThe opening is slow. '),
      ...step('Use down-bow for the first phrase. '),
      ...step(' Once you tap **Learn** on that card, it shows the notes. \n\n**General approach for the opening:**\n\nThe opening is slow. It begins with a descending line.'),
    ], gate);
    const text = said(out);
    expect(text.match(/it shows the notes/g)).toHaveLength(1);
    expect(text.match(/General approach for the opening/g)).toHaveLength(1);
    expect(text).toContain('It begins with a descending line.');
  });
});

describe('a restart that says a read sentence again in other words', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('drops a restarted sentence whose words were all read, and keeps the new sentence after it', async () => {
    const open: Gate = { active: () => true, check: () => null, onIssue: () => {} };
    const out = await runGate([
      ...step('I recommend opening it in the Playground with Wait for me at a slow speed, and the card shows the notes as you progress through the opening. '),
      ...step('I recommend opening it in the Playground with Wait for me at a slow speed, and the card shows the notes as you progress. Then teach the first phrase slowly.'),
    ], open);
    const text = said(out);
    expect(text.match(/I recommend opening it/g)).toHaveLength(1);
    expect(text).toContain('Then teach the first phrase slowly.');
  });
});

describe('the owed line goes last, after the whole answer', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('sends the unable-to-check line after words a later step writes, not in the middle', async () => {
    const spent: Gate = { active: () => false, check: (draft) => (draft.includes('BAD') ? { mode: 'stop', problem: 'x', says: 'y' } : null), onIssue: () => {} };
    const out = await runGate([
      ...step('Good sentence here. '),
      ...step('BAD claim here. '),
      ...step('Then more words follow.'),
    ], spent);
    const text = said(out);
    expect(text.startsWith('Good sentence here. Then more words follow.')).toBe(true);
    expect(text.endsWith(`\n\n${LEFT_OUT}`)).toBe(true);
    expect(text.match(/could not check the rest/g)).toHaveLength(1);
  });
});

describe('a new sentence that reuses common words is not a repeat', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('keeps a new sentence after a stop that shares only common phrases with what was read', async () => {
    const open: Gate = { active: () => true, check: (draft) => (draft.includes('STOPME') ? { mode: 'stop', problem: 'x', says: 'y' } : null), onIssue: () => {} };
    const out = await runGate([
      ...step('The C string sits an octave and a fourth lower than the violin. Its open note is written on the space below the staff. '),
      ...step('STOPME the next claim. '),
      ...step('Finger 2 stops E3, written on the space just below the bottom line of the staff.'),
    ], open);
    expect(said(out)).toContain('Finger 2 stops E3, written on the space just below the bottom line of the staff.');
  });
});

describe('an initial is not the end of a sentence', () => {
  const said = (out: unknown[]) => (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
  const step = (text: string) => [
    { type: 'start-step' },
    { type: 'text-start', id: 't' },
    { type: 'text-delta', id: 't', text },
    { type: 'text-end', id: 't' },
    { type: 'finish-step' },
  ];
  it('does not repeat a restarted J. S. Bach sentence after a stop', async () => {
    const open: Gate = { active: () => true, check: (draft) => (draft.includes('BAD') ? { mode: 'stop', problem: 'x', says: 'y' } : null), onIssue: () => {} };
    const out = await runGate([
      ...step("The Chaconne is in the library for violin, by J. S. Bach's Partita No. 2. "),
      ...step('BAD claim here. '),
      ...step("The Chaconne is in the library for violin, by J. S. Bach's Partita No. 2. Tap Learn on the card to open it."),
    ], open);
    const text = said(out);
    expect(text.match(/Partita No\. 2/g)).toHaveLength(1);
    expect(text).toContain('Tap Learn on the card to open it.');
  });
});

describe('a buffered answer is shown only after its words are checked', () => {
  const deltas = (out: unknown[]) => out.filter((p): p is { type: 'text-delta'; text: string } => (p as { type?: string }).type === 'text-delta').map((p) => p.text);
  // A gate that stops any sentence containing BAD, and passes the rest.
  function badGate(held: string[]): Gate {
    return {
      active: () => true,
      check: (draft) => {
        const last = draft.split(/(?<=[.!?])\s+/).at(-1) ?? '';
        if (!/BAD/.test(last)) return null;
        return { mode: 'stop', problem: 'says BAD', says: 'says good' } as never;
      },
      onIssue: (_issue, text) => { held.push(text); },
    };
  }
  it('sends a step of two sentences as one text delta, not one per sentence', async () => {
    const out = await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: 'The first sentence is here. ' },
        { type: 'text-delta', id: 't', text: 'The second sentence follows it.' },
        { type: 'text-end', id: 't' },
        { type: 'finish-step' },
      ],
      badGate([]),
      { buffer: true },
    );
    expect(deltas(out)).toEqual(['The first sentence is here. The second sentence follows it.']);
  });
  it('still drops a sentence the check stops, and keeps the sentences before it', async () => {
    const held: string[] = [];
    const out = await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: 'Good opening sentence here. BAD claim sits here. ' },
        { type: 'text-end', id: 't' },
        { type: 'finish-step' },
      ],
      badGate(held),
      { buffer: true },
    );
    expect(deltas(out).join('').trim()).toBe('Good opening sentence here.');
    expect(held).toHaveLength(1);
  });
  it('without the buffer, each sentence goes out as its own delta', async () => {
    const out = await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: 'The first sentence is here. The second sentence follows it.' },
        { type: 'text-end', id: 't' },
        { type: 'finish-step' },
      ],
      badGate([]),
    );
    expect(deltas(out).length).toBeGreaterThan(1);
  });
});

describe('a buffered answer does not say the same sentence twice', () => {
  it('drops a sentence repeated later in the same step', async () => {
    const out = await runGate(
      [
        { type: 'start-step' },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', text: 'Finger one gives D on the C string today.\n\nThe key difference is string length.\n\nFinger one gives D on the C string today.' },
        { type: 'text-end', id: 't' },
        { type: 'finish-step' },
      ],
      { active: () => true, check: () => null, onIssue: () => {} },
      { buffer: true },
    );
    const text = (out as Array<{ type: string; text?: string }>).filter((p) => p.type === 'text-delta').map((p) => p.text).join('');
    expect(text.split('Finger one gives D on the C string today.')).toHaveLength(2);
    expect(text).toContain('The key difference is string length.');
  });
});

