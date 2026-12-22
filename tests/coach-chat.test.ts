import { describe, expect, it } from 'vitest';
import type { UIMessage } from 'ai';
import { fitRequest, followTop, friendlyError, nextStepFor, stillThinking } from '@/lib/coach/chat';
import { findFretClaims } from '@/lib/coach/fretclaims';
import { buildTools } from '@/lib/agent/tools';
import { workspaceSchema } from '@/lib/agent/context';
import { getTuning } from '@/lib/theory/instruments';
import { findIssue, gateGuard, LEFT_OUT, type Gate } from '@/lib/agent/guards';
import { wrapLists } from '@/lib/agent/repair';

const msg = (id: string, role: 'user' | 'assistant', text: string) => ({ id, role, parts: [{ type: 'text', text }] }) as UIMessage;

describe('a request the server will take', () => {
  it('drops the oldest turns of a long conversation and starts on a question', () => {
    const long = Array.from({ length: 10 }, (_, i) => msg(`m${i}`, i % 2 ? 'assistant' : 'user', 'x'.repeat(2000)));
    const kept = fitRequest(long, 9000);
    expect(kept[0]!.role).toBe('user');
    expect(kept.at(-1)!.id).toBe('m9');
    expect(JSON.stringify(kept).length).toBeLessThan(9000);
  });
  it('never drops the newest message, and leaves a short conversation alone', () => {
    const one = [msg('a', 'user', 'x'.repeat(5000))];
    expect(fitRequest(one, 100)).toEqual(one);
    const short = [msg('a', 'user', 'hi'), msg('b', 'assistant', 'hello')];
    expect(fitRequest(short)).toEqual(short);
  });
});

describe('following an answer as it grows', () => {
  const view = { clientHeight: 500 };
  it('keeps the newest words in view until the first line reaches the top, then holds', () => {
    expect(followTop({ ...view, scrollTop: 100, scrollHeight: 700, answerTop: 560 })).toBe(200);
    expect(followTop({ ...view, scrollTop: 200, scrollHeight: 2000, answerTop: 560 })).toBe(552);
    expect(followTop({ ...view, scrollTop: 552, scrollHeight: 3000, answerTop: 560 })).toBeNull();
  });
});

describe('what a failure tells the learner', () => {
  it('never shows the browser’s own words for a lost connection', () => {
    for (const m of ['Failed to fetch', 'Load failed', 'network error']) expect(friendlyError(new Error(m), 200)).toMatch(/could not be reached/);
    expect(friendlyError(new Error('Failed to fetch'), 0, false)).toMatch(/offline/);
    expect(friendlyError(new Error('{"error":"Type a question first."}'), 400)).toBe('Type a question first.');
  });
  it('offers to edit a refused message rather than to throw the conversation away', () => {
    expect([400, 413, 500, 0].map(nextStepFor)).toEqual(['edit', 'new', 'retry', 'retry']);
  });
  it('shows the coach is thinking after a lookup and before the words', () => {
    expect(stillThinking(msg('a', 'user', 'hi'))).toBe(true);
    expect(stillThinking(msg('a', 'assistant', 'The notes'))).toBe(false);
    expect(stillThinking({ id: 'a', role: 'assistant', parts: [{ type: 'tool-x', state: 'output-available' }] } as never)).toBe(true);
    expect(stillThinking({ id: 'a', role: 'assistant', parts: [{ type: 'tool-x', state: 'input-streaming' }] } as never)).toBe(false);
  });
});

describe('a note named with its string and fret in a list', () => {
  const bass = getTuning('bass4', 'standard');
  const wrong = (t: string, tuning = bass) => findFretClaims(t, tuning).filter((c) => c.verdict === 'mismatch').map((c) => `${c.claimed}>${c.actual}`);
  it('catches the wrong scale a live answer gave', () => {
    expect(wrong('- C (3rd fret, D string) - ring finger')).toEqual(['C>F']);
    expect(wrong('starting on the 3rd fret of the G string (low G), ascending')).toEqual(['G>A♯']);
    expect(wrong('4. **C** – 3rd fret, D string (ring)')).toEqual(['C>F']);
    expect(wrong('4. **C** – 3rd fret, A string (ring)\n5. **G** – 3rd fret, low E string')).toEqual([]);
    expect(wrong('E4 — D string, fret 4')).toEqual(['E>F♯']);
    expect(wrong('- D string: fret 2 (F♯, middle finger)')).toEqual(['F♯>E']);
    expect(wrong('* A string: A (open), B (fret 2), D (fret 3)')).toEqual(['D>C']);
    expect(wrong('the B string gives you the B note (the 5th) at fret 10', getTuning('bass5', 'standard'))).toEqual(['B>A']);
  });
  it('reads a table by its headings', () => {
    const table = (rows: string) => `| Note | String | Fret | Finger |\n|---|---|---|---|\n${rows}`;
    expect(wrong(table('| G₁ | E (4th) | 3 | 3 (ring) |\n| A₁ | A (3rd) | open | 0 |\n| F♯₂ | D (2nd) | 4 | 4 |'))).toEqual([]);
    expect(wrong(table('| **C** | D | 3 | ring |'))).toEqual(['C>F']);
    expect(findFretClaims('| Chord | Feel |\n|---|---|\n| C | bright |', bass)).toEqual([]);
  });
  it('leaves the right ones alone, and a bracket that is not a note', () => {
    const right = '- C (3rd fret, A string)\n- F♯ (2nd fret on E string)\nE4 — D string, fret 2, middle finger\n- D string: fret 2 (E, middle finger)\n* E string: E (open), G (fret 3), A (fret 5)';
    expect(wrong(right)).toEqual([]);
    expect(findFretClaims(right, bass).length).toBeGreaterThanOrEqual(6);
    expect(findFretClaims('Low E string: fret 1 (index finger); a (3rd fret, D string)', bass)).toEqual([]);
  });
});

describe('a restarted answer arriving in small pieces', () => {
  const run = async (first: string, second: string, size: number) => {
    const gate: Gate = { active: () => true, check: () => null, onIssue: () => {} };
    const step = (id: string, t: string) => [{ type: 'start-step' }, { type: 'text-start', id }, ...Array.from({ length: Math.ceil(t.length / size) }, (_, i) => ({ type: 'text-delta', id, text: t.slice(i * size, (i + 1) * size) })), { type: 'text-end', id }, { type: 'finish-step' }];
    const src = new ReadableStream({ start(c) { [...step('a', first), ...step('b', second)].forEach((p) => c.enqueue(p)); c.close(); } });
    const reader = src.pipeThrough((gateGuard(gate) as unknown as (o: unknown) => TransformStream)({})).getReader();
    const out: Record<string, string> = {};
    for (let r = await reader.read(); !r.done; r = await reader.read()) if (r.value.type === 'text-delta') out[r.value.id] = (out[r.value.id] ?? '') + r.value.text;
    return out;
  };
  const said = 'Play the scale from the open string.\n\n- A (open A string) - open\n- B (2nd fret, A string) - middle\n\n**Tip:** Start slowly, one clean note at a time. The scale uses mostly open strings and simple fingers. ';
  it('shows nothing twice, whatever the size of the pieces', async () => {
    for (const size of [1, 3, 7, 40, 5000]) expect((await run(said, said, size)).b ?? '', `size ${size}`).toBe('');
  });
  it('keeps what is new, with its list number', async () => {
    const list = '**Key tips:**\n\n1. **Barre:** Press the low E and high E strings down firmly. ';
    for (const size of [1, 7, 5000]) {
      const out = await run(list, `${list}Keep your thumb behind the neck.\n\n2. **Arch:** Curve the other fingers.`, size);
      expect(out.b!.trim(), `size ${size}`).toBe('Keep your thumb behind the neck.\n\n2. **Arch:** Curve the other fingers.');
    }
  });
});

describe('a live cello answer that reworded its opening and said the rest again', () => {
  const list = '- **C string**: C2 (lowest)\n- **G string**: G2\n- **D string**: D3\n- **A string**: A3 (highest)\n\nEach string is tuned a perfect fifth above the last, all the way up. The A string sounds just below middle C, at 220 Hz.';
  const run = async (first: string, second: string, size: number) => {
    const gate: Gate = { active: () => true, check: () => null, onIssue: () => {} };
    const step = (id: string, t: string) => [{ type: 'start-step' }, { type: 'text-start', id }, ...(t.match(new RegExp(`[^]{1,${size}}`, 'g')) ?? []).map((text) => ({ type: 'text-delta', id, text })), { type: 'text-end', id }, { type: 'finish-step' }];
    const src = new ReadableStream({ start(c) { [...step('a', first), ...step('b', second)].forEach((p) => c.enqueue(p)); c.close(); } });
    const reader = src.pipeThrough((gateGuard(gate) as unknown as (o: unknown) => TransformStream)({})).getReader();
    let b = '';
    for (let r = await reader.read(); !r.done; r = await reader.read()) if (r.value.type === 'text-delta' && r.value.id === 'b') b += r.value.text;
    return b;
  };
  const first = `A cello is tuned in fifths, from low to high:\n\n${list}`;
  it('says it once, with no heading left over an empty list', async () => {
    for (const size of [1, 7, 5000]) expect((await run(first, `A cello in standard tuning has four strings, going from low to high:\n\n${list}`, size)).trim(), `size ${size}`).toBe('');
  });
  it('keeps a new list whose lines were read under another heading, and its blank lines', async () => {
    const fresh = 'Now the same strings an octave higher on viola:\n\n- **G string**: G2\n- **D string**: D3\n\nBow each one slowly, with the arm loose.\n\nThen rest.';
    for (const size of [1, 7, 5000]) expect((await run(first, fresh, size)).trim(), `size ${size}`).toBe(fresh);
    const ending = 'Tune these two first, then stop:\n\n- **G string**: G2\n- **D string**: D3';
    for (const size of [1, 7, 5000]) expect((await run(first, ending, size)).trim(), `size ${size}`).toBe(ending);
  });
});

describe('how far apart the strings are tuned', () => {
  const issue = (instrument: string, text: string, tuning = 'standard') => findIssue({ text, called: [], finishReason: 'stop' } as never, { instrument, tuning } as never, false);
  it('stops a cello or violin tuned in fourths, and a bass tuned in fifths', () => {
    expect(issue('cello', 'A cello is tuned in fourths, from low to high.')).toMatchObject({ mode: 'stop', problem: expect.stringContaining('a perfect 5th, a perfect 5th, a perfect 5th') });
    expect(issue('violin', 'Each string is tuned a perfect fourth below the next.')).toMatchObject({ mode: 'stop' });
    expect(issue('bass4', 'The strings are tuned in fifths.')).toMatchObject({ mode: 'stop' });
  });
  it('leaves what is right, and a comparison, alone', () => {
    for (const [i, t] of [['cello', 'A cello is tuned in fifths.'], ['guitar', 'A guitar is tuned in fourths, with one third.'], ['bass4', 'A bass is tuned in perfect fourths.'], ['violin', 'A guitar is tuned in fourths, but a violin is not.'], ['cello', 'Unlike a bass, which is tuned in fourths, you have wide gaps.']] as const)
      expect(JSON.stringify(issue(i, t) ?? ''), t).not.toContain('apart');
  });
});

describe('a string the instrument does not have', () => {
  const issue = (instrument: string, text: string, tuning = 'standard') => JSON.stringify(findIssue({ text, called: [], finishReason: 'stop' } as never, { instrument, tuning } as never, false) ?? '');
  it('stops a bass with a high E string, and other strings that are not there', () => {
    for (const [i, t] of [['bass4', 'Play G on the high E string.'], ['bass4', 'Move to the B string.'], ['bass4', 'Start on the 6th string.'], ['cello', 'Cross to the E string.'], ['ukulele', 'Mute the D string.']] as const) expect(issue(i, t), t).toContain('Your answer names the');
  });
  it('leaves real strings, comparisons and other tunings alone', () => {
    for (const [i, t, tu] of [['bass4', 'Start on the low E string, then the 1st string.'], ['guitar', 'The high E string, the B string and the 6th string.'], ['ukulele', 'The high G string rings.'], ['bass5', 'The low B string.'], ['guitar', 'The 7th string is tuned to B.'], ['bass4', 'A 5-string bass adds a B string.'], ['cello', 'A violin has an E string; you do not.'], ['guitar', 'The low E string drops to D.', 'dropD'], ['cello', 'The C string and the A string.']] as const) expect(issue(i, t, tu), t).not.toContain('Your answer names the');
  });
});

describe('faults a live conversation showed', () => {
  it('leaves no list number behind when its line is stopped', async () => {
    const gate: Gate = { active: () => true, check: (d) => (d.includes('low E') ? { mode: 'stop', problem: 'p', says: 's' } : null), onIssue: () => {} };
    const text = 'This week:\n\n1. Hold Em for a while.\n2. Add low E and strum.\n';
    for (const size of [1, 5, 500]) {
      const parts = [{ type: 'start-step' }, { type: 'text-start', id: 'a' }, ...(text.match(new RegExp(`[^]{1,${size}}`, 'g')) ?? []).map((t) => ({ type: 'text-delta', id: 'a', text: t })), { type: 'text-end', id: 'a' }, { type: 'finish-step' }];
      const src = new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } });
      const reader = src.pipeThrough((gateGuard(gate) as unknown as (o: unknown) => TransformStream)({})).getReader();
      let out = '';
      for (let r = await reader.read(); !r.done; r = await reader.read()) if (r.value.type === 'text-delta') out += r.value.text;
      expect(out.trim(), `size ${size}`).toBe('This week:\n\n1. Hold Em for a while.');
    }
  });
  it('stops thumb position taught with the thumb behind the neck', () => {
    const issue = (text: string) => JSON.stringify(findIssue({ text, called: [], finishReason: 'stop' } as never, { instrument: 'cello', tuning: 'standard' } as never, false) ?? '');
    expect(issue('Thumb position on cello is when the thumb is placed **behind the middle of the fingerboard**, supporting the hand from below rather than at the edge like in first position.')).toContain('across the strings');
    for (const ok of ['In thumb position the thumb comes up from behind the neck and rests on the strings.', 'In thumb position the thumb is no longer behind the neck.', 'In first position the thumb rests behind the neck.']) expect(issue(ok), ok).not.toContain('across the strings');
  });
});

describe('what the coach is given and what it may leave', () => {
  it('gives a fretted instrument its scale in order, so no fret is worked out from memory', async () => {
    const tools = buildTools(workspaceSchema.parse({ instrument: 'bass4', tuning: 'standard' })) as any;
    const out = await tools.lookup_scale.execute({ root: 'G', scale: 'major' }, {});
    expect(out.inOrder).toEqual(['G1 (E string, fret 3, finger 3)', 'A1 (A string, open)', 'B1 (A string, fret 2, finger 2)', 'C2 (A string, fret 3, finger 3)', 'D2 (D string, open)', 'E2 (D string, fret 2, finger 2)', 'F♯2 (D string, fret 4, finger 4)', 'G2 (G string, open)']);
  });
  it('says so when an answer ends on a heading with nothing under it', async () => {
    const gate: Gate = { active: () => true, check: () => null, onIssue: () => {} };
    for (const [text, owed] of [['Play it from the 3rd fret:\n\n**G major scale (one octave):**\n', true], ['Play it slowly.', false]] as const) {
      const src = new ReadableStream({ start(c) { [{ type: 'start-step' }, { type: 'text-start', id: 'a' }, { type: 'text-delta', id: 'a', text }, { type: 'text-end', id: 'a' }, { type: 'finish-step' }].forEach((p) => c.enqueue(p)); c.close(); } });
      const reader = src.pipeThrough((gateGuard(gate) as unknown as (o: unknown) => TransformStream)({})).getReader();
      let out = '';
      for (let r = await reader.read(); !r.done; r = await reader.read()) if (r.value.type === 'text-delta') out += r.value.text;
      expect(out.includes(LEFT_OUT)).toBe(owed);
    }
  });
  it('counts the sharps and flats of a key', () => {
    const issue = (text: string) => JSON.stringify(findIssue({ text, called: [], finishReason: 'stop' } as never, { instrument: 'piano', tuning: 'standard' } as never, false) ?? '');
    expect(issue('The G major scale has 7 sharps (F♯), not flats.')).toContain('G major has 1 sharp in');
    expect(issue('D minor has two flats.')).toContain('D minor has 1 flat in');
    for (const ok of ['G major has one sharp.', 'B♭ major has 2 flats.', 'F♯ minor has three sharps.', 'C major has no sharps or flats.', 'A minor has no sharps.', 'E♭ major has three flats.']) expect(issue(ok), ok).not.toContain('key signature');
  });
});

describe('one value where a tool takes a list', () => {
  const schema = { type: 'object', properties: { symbols: { type: 'array', items: { type: 'string' } }, key: { type: 'string' } } } as never;
  it('becomes a list of one; anything else is left for the model', () => {
    expect(wrapLists('{"symbols":"C","key":"C"}', schema)).toBe('{"symbols":["C"],"key":"C"}');
    expect(wrapLists('{"symbols":["C"]}', schema)).toBeNull();
    expect(wrapLists('{"key":3}', schema)).toBeNull();
    expect(wrapLists('not json', schema)).toBeNull();
  });
});
