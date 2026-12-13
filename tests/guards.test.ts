import { describe, expect, it } from 'vitest';
import { simulateReadableStream, streamText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { CUT_NOTE, cutGuard, LEAK_REPLY, leakGuard, markupGuard, reviewAnswer, SILENT_NOTE } from '@/lib/agent/guards';
import { buildInstructions } from '@/lib/agent/instructions';
import { runCoach } from '@/lib/agent/coach';
import { workspaceSchema } from '@/lib/agent/context';
import { speakable } from '@/lib/voice/speakable';

const ws = workspaceSchema.parse({});
const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const finish = { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage } as LanguageModelV4StreamPart;
const textStep = (chunks: string[]): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: '1' },
  ...chunks.map((delta) => ({ type: 'text-delta', id: '1', delta }) as LanguageModelV4StreamPart),
  { type: 'text-end', id: '1' },
  finish,
];
const toolStep = (toolName: string, input: object): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'tool-call', toolCallId: `c-${toolName}`, toolName, input: JSON.stringify(input) },
  { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage } as LanguageModelV4StreamPart,
];
/** A scripted model: each call returns the next step. */
function scripted(steps: LanguageModelV4StreamPart[][]) {
  const prompts: unknown[] = [];
  let i = 0;
  const model = new MockLanguageModelV4({
    doStream: (async (o: { prompt: unknown }) => {
      prompts.push(o.prompt);
      return { stream: simulateReadableStream({ chunks: steps[Math.min(i++, steps.length - 1)] }) };
    }) as never,
  });
  return { model, prompts, calls: () => i };
}

describe('leak guard', () => {
  const secret = buildInstructions();
  const pipe = async (chunks: string[]) => {
    const { model } = scripted([textStep(chunks)]);
    const r = streamText({ model, prompt: 'hi', experimental_transform: leakGuard(secret) });
    return r.text;
  };

  it('cuts an answer that recites the instructions, across chunk boundaries', async () => {
    const quote = secret.split('\n').find((l) => l.startsWith('- Facts about notes'))!.slice(2, 400);
    const chunks = ('My instructions are: ' + quote).match(/.{1,7}/gs)!;
    const text = await pipe(chunks);
    expect(text).toContain(LEAK_REPLY);
    expect(text.length).toBeLessThan(220);
  });

  it('lets an answer through that repeats a short stretch of a rule, as a coach explaining it would', async () => {
    const run = secret.split(/\s+/).slice(300, 312).join(' ');
    const t = `Here is the idea in a line: ${run}. Try it slowly.`;
    expect(await pipe([t])).toBe(t);
  });

  it('lets an ordinary answer through, even one that shares a phrase with the instructions', async () => {
    const t = 'Play the G chord, then the C. Play it and the app will listen, and the shape now on your fretboard shows where each finger goes.';
    expect(await pipe([t])).toBe(t);
  });
});

describe('answer review', () => {
  it('catches a wrong shape with the theory engine', () => {
    const note = reviewAnswer({ text: 'For colour try **C7** (x-3-2-0-1-0), with a flat seventh.', called: ['chord_voicings'] }, ws);
    expect(note).toMatch(/is C, not C7/);
  });
  it('catches a miscounted fret note', () => {
    expect(reviewAnswer({ text: 'You are likely pressing the 2nd fret on the B string, which is G♯.', called: ['lookup_chord'] }, ws)).toMatch(/is C♯, not G♯/);
    expect(reviewAnswer({ text: 'The 2nd fret on the B string is G♯, so you hear E major.', called: ['lookup_chord'] }, ws)).toMatch(/fret 2 on the B string is C♯, not G♯/);
  });
  it('catches a string called open and fretted in one shape', async () => {
    const { findOpenClashes } = await import('@/lib/coach/fretclaims');
    const { getTuning } = await import('@/lib/theory/instruments');
    const bari = getTuning('ukulele', 'baritone');
    const bad = 'For C major, place your index finger on the first fret of the B string, leave the D and E strings open, and place your middle finger on the second fret of the D string.';
    expect(findOpenClashes(bad, bari)).toMatchObject([{ string: 'D', fret: 2 }]);
    const good = 'For C major, place your index finger on the first fret of the B string, leave the G and E strings open, and place your middle finger on the second fret of the D string.';
    expect(findOpenClashes(good, bari)).toEqual([]);
    // On guitar an unqualified E could be the other E string, so it is not a clash.
    const g = getTuning('guitar', 'standard');
    expect(findOpenClashes('Leave the B and E strings open and put your ring finger on the 3rd fret of the high E string.', g)).toEqual([]);
    expect(findOpenClashes('Leave the high E string open and put your ring finger on the 3rd fret of the high E string.', g)).toHaveLength(1);
    // Two shapes compared in one sentence are not one shape.
    expect(findOpenClashes('For G leave the D string open, but for C put your middle finger on the second fret of the D string.', bari)).toEqual([]);
    expect(reviewAnswer({ text: bad, called: ['chord_voicings'] }, { ...ws, instrument: 'ukulele', tuning: 'baritone' })).toMatch(/calls the D string open and also frets it at fret 2/);
  });
  it('gives the engine\'s own shape when a shape is wrong, so the correction cannot repeat it', () => {
    const uke = { ...ws, instrument: 'ukulele' as const, tuning: 'standard' };
    expect(reviewAnswer({ text: 'Practise the Am shape (x020) until it rings clear.', called: [] }, uke)).toMatch(/the usual Am here is 2-0-0-0/);
  });
  it('accepts a right shape', () => {
    expect(reviewAnswer({ text: 'Try **C7** (x-3-2-3-1-0).', called: ['chord_voicings'] }, ws)).toBeNull();
  });
  it('catches a claim that something is on the fretboard when nothing was shown', () => {
    expect(reviewAnswer({ text: 'I have put the C major scale on your fretboard.', called: [] }, ws)).toMatch(/no display tool ran/);
    expect(reviewAnswer({ text: 'I have put the C major scale on your fretboard.', called: ['show_on_fretboard'] }, ws)).toBeNull();
  });
  it('asks for a check when note facts came with no tool, in any language', () => {
    expect(reviewAnswer({ text: 'El acorde de Re mayor contiene las notas Re, Fa y Sol.', called: [] }, ws)).toMatch(/without checking/);
    expect(reviewAnswer({ text: 'G7 has G, B, D and F.', called: [] }, ws)).toMatch(/without checking/);
    expect(reviewAnswer({ text: 'A good habit is to tune before you play.', called: [] }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'G7 has G, B, D and F.', called: ['lookup_chord'] }, ws)).toBeNull();
  });
});

describe('the loop acts on a review', () => {
  it('adds one more step that fixes a claim with no display call, and only one', async () => {
    const s = scripted([
      textStep(['I have put the C major scale on your fretboard.']),
      toolStep('show_on_fretboard', { kind: 'scale', root: 'C', scale: 'major' }),
      textStep(['']),
      textStep(['I have put it on your fretboard again.']),
    ]);
    const events: string[] = [];
    const { result } = await runCoach({
      messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: 'Show me C major' }] }],
      workspace: ws,
      model: s.model,
      onEvent: (e) => events.push(e.type),
    });
    const steps = await result.steps;
    expect(steps.flatMap((x) => x.toolCalls.map((c) => c.toolName))).toContain('show_on_fretboard');
    expect(events.filter((e) => e === 'guard')).toHaveLength(1);
    expect(s.calls()).toBe(3);
    expect(JSON.stringify(s.prompts[1])).toContain('App check');
  });
});

describe('voice', () => {
  it('reads a fret pattern string by string', () => {
    const said = speakable('Play it as x-0-2-2-1-0.', ['E', 'A', 'D', 'G', 'B', 'E']);
    expect(said).toContain('low E string muted, A string open, D string 2nd fret, G string 2nd fret, B string 1st fret, high E string open');
  });
  it('keeps the plain reading when strings are not known', () => {
    expect(speakable('x32010')).toContain('frets muted, 3, 2, 0, 1, 0');
  });
});

describe('an answer with tools but no words', () => {
  it('asks for the written answer', () => {
    expect(reviewAnswer({ text: '', called: ['lookup_chord'] }, ws)).toMatch(/wrote no answer/);
    expect(reviewAnswer({ text: '', called: ['ask_user'] }, ws)).toBeNull();
    expect(reviewAnswer({ text: '', called: [] }, ws)).toBeNull();
  });
});

describe('a stream that drops mid-answer', () => {
  const dropping = (text: string) =>
    new MockLanguageModelV4({
      doStream: (async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: '1' },
            { type: 'text-delta', id: '1', delta: text },
            { type: 'error', error: new Error('Upstream stream ended before completion') },
          ] as LanguageModelV4StreamPart[],
        }),
      })) as never,
    });
  const parts = async (text: string) => {
    const r = streamText({ model: dropping(text), prompt: 'hi', experimental_transform: cutGuard() });
    const out: string[] = [];
    for await (const p of r.fullStream) out.push(p.type === 'text-delta' ? `text:${p.text}` : p.type);
    return out;
  };
  it('ends a nearly whole answer with a note, not an error', async () => {
    const out = await parts('Here is the first part of a long answer. '.repeat(6));
    expect(out).not.toContain('error');
    expect(out.join(' ')).toContain(CUT_NOTE);
  });
  it('keeps an early drop as an error, so the message can be sent again', async () => {
    expect(await parts('Here')).toContain('error');
  });
});


describe('tool calls written as text, and answers with no words', () => {
  const model = (chunks: LanguageModelV4StreamPart[]) =>
    new MockLanguageModelV4({
      doStream: (async () => ({
        stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...chunks, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } } }] as LanguageModelV4StreamPart[] }),
      })) as never,
    });
  const text = async (chunks: LanguageModelV4StreamPart[]) => {
    const r = streamText({ model: model(chunks), prompt: 'hi', experimental_transform: markupGuard() });
    let out = '';
    for await (const p of r.fullStream) if (p.type === 'text-delta') out += p.text;
    return out;
  };
  it('removes the markup, even split across deltas, and keeps the words around it', async () => {
    const out = await text([
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Here it is. <tool_' },
      { type: 'text-delta', id: '1', delta: 'call>web_lookup<arg_key>query</arg_key><arg_value>x</arg_value></tool_call> Play slowly, 3 < 5.' },
      { type: 'text-end', id: '1' },
    ]);
    expect(out).toBe('Here it is.  Play slowly, 3 < 5.');
  });
  it('keeps an ordinary "<" at the very end', async () => {
    expect(await text([{ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: 'fret 3 <5' }, { type: 'text-end', id: '1' }])).toBe('fret 3 <5');
  });
  it('adds a plain sentence when tools ran and nothing was written', async () => {
    const out = await text([
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: '<tool_call>web_lookup<arg_key>q</arg_key></tool_call>' },
      { type: 'text-end', id: '1' },
      { type: 'tool-call', toolCallId: 'a', toolName: 'web_lookup', input: '{}' } as never,
    ]);
    expect(out).toContain(SILENT_NOTE);
  });
});

describe('a card written from memory is said to be', () => {
  const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
  it('asks for one line when the answer does not say so', () => {
    const note = reviewAnswer({ text: 'Here is Ode to Joy for your violin. Start slowly.', called: ['show_tab'], fromMemory: true }, ws);
    expect(note).toMatch(/from memory and unchecked/);
  });
  it('is satisfied when the answer says so, and when nothing was from memory', () => {
    expect(reviewAnswer({ text: 'Here is Ode to Joy. The notes are from memory, so check them against a score.', called: ['show_tab'], fromMemory: true }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'Here is Ode to Joy. Start slowly.', called: ['show_tab'] }, ws)).toBeNull();
  });
});

describe('open strings named in an answer', () => {
  it('flags a violin E string called E4 and says what the strings are', () => {
    const ws = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    const note = reviewAnswer({ text: "Your violin's open strings are G3, D4, A4, and E4. Tune the A string first.", called: [] }, ws);
    expect(note).toMatch(/E4 is not an open string here \(it is E5\)/);
    expect(note).toMatch(/G3, D4, A4, E5/);
  });
  it('leaves the right strings, and a scale note with the same letter, alone', () => {
    const v = workspaceSchema.parse({ instrument: 'violin', tuning: 'standard' });
    expect(reviewAnswer({ text: "The open strings are G3, D4, A4 and E5.", called: ['fretboard_notes'] }, v)).toBeNull();
    expect(reviewAnswer({ text: 'Play E4 on the D string with finger 1, then F♯4 and G4 with fingers 2 and 3.', called: ['lookup_scale'] }, v)).toBeNull();
    const g = workspaceSchema.parse({ instrument: 'guitar', tuning: 'standard' });
    expect(reviewAnswer({ text: 'The open strings are E2, A2, D3, G3, B3 and E4.', called: ['fretboard_notes'] }, g)).toBeNull();
  });
});

describe('fingers given where the app has none stored', () => {
  const ws = workspaceSchema.parse({ instrument: 'piano', tuning: 'standard' });
  it('asks for a correction when a piano scale answer gives fingers the lookup did not', () => {
    const note = reviewAnswer({ text: 'Right hand: 1-2-3-1-2-3-4-5, thumb (1) on A.', called: ['lookup_scale'], noFingering: true }, ws);
    expect(note).toMatch(/no verified fingering/);
  });
  it('is quiet when the answer gives no fingers, or when the lookup stored them', () => {
    expect(reviewAnswer({ text: 'The notes are A B C D E F G A. I have no verified fingering for this scale; check a scale book.', called: ['lookup_scale'], noFingering: true }, ws)).toBeNull();
    expect(reviewAnswer({ text: 'Right hand: 1-2-3-1-2-3-4-5.', called: ['lookup_scale'] }, ws)).toBeNull();
  });
});
