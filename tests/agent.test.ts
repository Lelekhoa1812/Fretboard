import { beforeEach, describe, expect, it } from 'vitest';
import { streamText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { fallbackModel } from '@/lib/agent/models';
import { chainDown, orderByHealth, recordFailure, resetHealth } from '@/lib/agent/health';
import { buildTools } from '@/lib/agent/tools';
import { prepareMessages } from '@/lib/agent/coach';
import { intervalBetween, parseNote } from '@/lib/theory/notes';
import { workspaceSchema, type Workspace } from '@/lib/agent/context';

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const stream = (parts: LanguageModelV4StreamPart[]) =>
  new ReadableStream<LanguageModelV4StreamPart>({
    start(c) {
      for (const p of parts) c.enqueue(p);
      c.close();
    },
  });
const textParts = (t: string): LanguageModelV4StreamPart[] => [
  { type: 'stream-start', warnings: [] },
  { type: 'text-start', id: '1' },
  { type: 'text-delta', id: '1', delta: t },
  { type: 'text-end', id: '1' },
  { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage } as LanguageModelV4StreamPart,
];
const model = (id: string, impl: () => Promise<{ stream: ReadableStream<LanguageModelV4StreamPart> }>) => new MockLanguageModelV4({ modelId: id, doStream: impl as never });
const failing = (status: number) => async () => {
  throw Object.assign(new Error(`HTTP ${status}`), { statusCode: status });
};

async function run(models: Record<string, MockLanguageModelV4>, order: string[], contentMs = 1000) {
  const served: string[] = [];
  const failed: string[] = [];
  const m = fallbackModel(order, {
    resolve: (id) => models[id],
    firstContentMs: 500,
    contentMs,
    onModelSelected: (id) => served.push(id),
    onAttemptFailed: (id) => failed.push(id),
  });
  const r = streamText({ model: m, prompt: 'hi', maxRetries: 0 });
  return { text: await r.text, served, failed };
}

describe('fallback model', () => {
  beforeEach(() => resetHealth());

  it('ends the step as a plain stop when a model calls a tool under tool choice none', async () => {
    const toolOnly: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'tool-input-start', id: 'c1', toolName: 'show_on_fretboard' },
      { type: 'tool-input-delta', id: 'c1', delta: '{"kind":"chords"}' },
      { type: 'tool-input-end', id: 'c1' },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'show_on_fretboard', input: '{"kind":"chords"}' },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage } as LanguageModelV4StreamPart,
    ];
    const m = fallbackModel(['a'], { resolve: () => model('a', async () => ({ stream: stream(toolOnly) })) });
    const r = streamText({ model: m, prompt: 'hi', toolChoice: 'none', maxRetries: 0 });
    // Without the drop the SDK throws a tool choice violation here and the answer is lost.
    expect(await r.text).toBe('');
    expect(await r.finishReason).toBe('stop');
    expect((await r.steps).flatMap((s) => s.toolCalls)).toHaveLength(0);
  });
  it('keeps the words a model wrote before a tool call it was not allowed to make', async () => {
    const mixed: LanguageModelV4StreamPart[] = [
      { type: 'stream-start', warnings: [] },
      { type: 'text-start', id: '1' },
      { type: 'text-delta', id: '1', delta: 'Here is the answer.' },
      { type: 'text-end', id: '1' },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'show_on_fretboard', input: '{}' },
      { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage } as LanguageModelV4StreamPart,
    ];
    const m = fallbackModel(['a'], { resolve: () => model('a', async () => ({ stream: stream(mixed) })) });
    const r = streamText({ model: m, prompt: 'hi', toolChoice: 'none', maxRetries: 0 });
    expect(await r.text).toBe('Here is the answer.');
  });

  it('moves to the next model when one fails before content, and cools the failed one', async () => {
    const out = await run({ a: model('a', failing(503)), b: model('b', async () => ({ stream: stream(textParts('ok')) })) }, ['a', 'b']);
    expect(out).toMatchObject({ text: 'ok', served: ['b'], failed: ['a'] });
    expect(orderByHealth(['a', 'b'])).toEqual(['b', 'a']);
  });

  it('treats an empty 200 response as a failure', async () => {
    const empty = model('a', async () => ({ stream: stream([{ type: 'stream-start', warnings: [] }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage } as LanguageModelV4StreamPart]) }));
    const out = await run({ a: empty, b: model('b', async () => ({ stream: stream(textParts('real')) })) }, ['a', 'b']);
    expect(out.text).toBe('real');
    expect(out.failed).toEqual(['a']);
  });

  it('does not commit to a model whose only text is whitespace', async () => {
    const blank = model('a', async () => ({ stream: stream(textParts('  \n')) }));
    const out = await run({ a: blank, b: model('b', async () => ({ stream: stream(textParts('real')) })) }, ['a', 'b']);
    expect(out).toMatchObject({ text: 'real', served: ['b'], failed: ['a'] });
  });

  it('asks the last model once more after an empty reply', async () => {
    let calls = 0;
    const flaky = model('a', async () => ({ stream: stream(++calls === 1 ? textParts('') : textParts('second time')) }));
    const out = await run({ a: flaky }, ['a']);
    expect(out.text).toBe('second time');
    expect(calls).toBe(2);
  });

  it('marks the chain down when every model fails, then tries one model while it is down (gateway outage)', async () => {
    let calls = 0;
    const down = (id: string) => model(id, async () => {
      calls++;
      throw Object.assign(new Error('No eligible upstream model is currently available'), { statusCode: 503 });
    });
    const models = { a: down('a'), b: down('b'), c: down('c') };
    await expect(run(models, ['a', 'b', 'c'])).rejects.toThrow();
    expect(calls).toBe(3);
    expect(chainDown(['a', 'b', 'c'])).toBe(true);
    await expect(run(models, ['a', 'b', 'c'])).rejects.toThrow();
    expect(calls).toBe(4);
  });

  it('probes the first configured model while the chain is down, even if another has cooled off sooner', async () => {
    const tried: string[] = [];
    const down = (id: string) => model(id, async () => {
      tried.push(id);
      throw Object.assign(new Error('down'), { statusCode: 503 });
    });
    const models = { a: down('a'), b: down('b') };
    recordFailure('a', { retryAfterMs: 300_000 }); // a sits out longest, so health order is b, a
    expect(orderByHealth(['a', 'b'])).toEqual(['b', 'a']);
    await expect(run(models, ['a', 'b'])).rejects.toThrow();
    expect(tried).toEqual(['b', 'a']);
    tried.length = 0;
    await expect(run(models, ['a', 'b'])).rejects.toThrow();
    expect(tried).toEqual(['a']);
  });

  it('clears the outage as soon as the one model tried answers', async () => {
    let up = false;
    const a = model('a', async () => {
      if (!up) throw Object.assign(new Error('down'), { statusCode: 503 });
      return { stream: stream(textParts('back')) };
    });
    const models = { a, b: model('b', failing(503)) };
    await expect(run(models, ['a', 'b'])).rejects.toThrow();
    expect(chainDown(['a', 'b'])).toBe(true);
    up = true;
    const out = await run(models, ['a', 'b']);
    expect(out).toMatchObject({ text: 'back', served: ['a'] });
    expect(chainDown(['a', 'b'])).toBe(false);
  });

  it('does not call it an outage when a model refused this one request (400)', async () => {
    await expect(run({ a: model('a', failing(503)), b: model('b', failing(400)) }, ['a', 'b'])).rejects.toThrow();
    expect(chainDown(['a', 'b'])).toBe(false);
  });

  it('does not cool a model for a request-specific 400', async () => {
    const out = await run({ a: model('a', failing(400)), b: model('b', async () => ({ stream: stream(textParts('ok')) })) }, ['a', 'b']);
    expect(out.text).toBe('ok');
    expect(orderByHealth(['a', 'b'])).toEqual(['a', 'b']);
  });

  it('times out a model that never produces content', async () => {
    const hang = model('a', async () => ({ stream: new ReadableStream<LanguageModelV4StreamPart>({ start: (c) => c.enqueue({ type: 'stream-start', warnings: [] }) }) }));
    const out = await run({ a: hang, b: model('b', async () => ({ stream: stream(textParts('late but fine')) })) }, ['a', 'b']);
    expect(out.text).toBe('late but fine');
  });

  it('times out a model whose connection never opens, on the short deadline', async () => {
    const dead = model('a', () => new Promise(() => {}));
    const t0 = Date.now();
    const out = await run({ a: dead, b: model('b', async () => ({ stream: stream(textParts('fine')) })) }, ['a', 'b'], 5000);
    expect(out.text).toBe('fine');
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('waits past the connection deadline for a slow first part, such as a whole tool call sent at once', async () => {
    const slow = model('a', async () => ({
      stream: new ReadableStream<LanguageModelV4StreamPart>({
        start(c) {
          c.enqueue({ type: 'stream-start', warnings: [] });
          setTimeout(() => {
            for (const p of textParts('slow but real').slice(1)) c.enqueue(p);
            c.close();
          }, 800);
        },
      }),
    }));
    const out = await run({ a: slow, b: model('b', async () => ({ stream: stream(textParts('fallback')) })) }, ['a', 'b'], 2000);
    expect(out).toMatchObject({ text: 'slow but real', served: ['a'] });
  });
});

describe('coach tools', () => {
  const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
  const exec = (t: any, input: any) => t.execute(input, { toolCallId: 't', messages: [] });

  it('rejects a fingering the engine did not produce', async () => {
    const tools = buildTools(ws);
    expect(await exec(tools.show_on_fretboard, { kind: 'chord', chord: 'Bm', voicingId: 'x-0-0-0-0-0' })).toHaveProperty('error');
    expect(await exec(tools.show_on_fretboard, { kind: 'chord', chord: 'Bm', voicingId: 'x-2-4-4-3-2' })).toHaveProperty('applied', true);
  });

  it('set_instrument changes the instrument for later calls in the same run', async () => {
    const tools = buildTools(ws);
    await exec(tools.set_instrument, { instrument: 'ukulele' });
    const out = await exec(tools.show_on_fretboard, { kind: 'chord', chord: 'G' });
    expect(out.voicings[0].id.split('-')).toHaveLength(4);
  });

  it('refuses an unknown tuning instead of silently using standard', async () => {
    expect(await exec(buildTools(ws).set_instrument, { instrument: 'guitar', tuning: 'drop-d' })).toHaveProperty('error');
    expect(await exec(buildTools(ws).set_instrument, { instrument: 'guitar', tuning: 'dropD' })).toMatchObject({ tuning: 'dropD' });
  });

  it('reads notes off a string', async () => {
    const out = await exec(buildTools(ws).fretboard_notes, { string: 6, fromFret: 0, toFret: 5 });
    expect(out.strings[0].frets).toBe('0:E 1:F 2:Gb 3:G 4:Ab 5:A');
  });

  it('names intervals by spelling', () => {
    const iv = (a: string, b: string) => intervalBetween(parseNote(a)!, parseNote(b)!).name;
    expect(iv('C', 'Eb')).toBe('minor third');
    expect(iv('C', 'D#')).toBe('augmented second');
    expect(iv('F#', 'C')).toBe('diminished fifth');
    expect(iv('A', 'A')).toBe('unison');
  });
});

describe('coach history', () => {
  it('drops incomplete tool calls and puts the workspace before the latest user turn', async () => {
    const out = await prepareMessages(
      [
        { id: 'a0', role: 'assistant', parts: [{ type: 'text', text: 'stray' }] },
        { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'show C' }] },
        { id: 'a1', role: 'assistant', parts: [{ type: 'tool-show_on_fretboard', toolCallId: 'c1', state: 'input-available', input: { kind: 'chord', chord: 'C' } } as never] },
        { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'and G?' }] },
      ],
      { instrument: 'guitar', tuning: 'standard', accidentals: 'flats', view: 'chords' },
    );
    expect(out[0].role).toBe('user');
    expect(JSON.stringify(out)).not.toContain('stray');
    expect(JSON.stringify(out)).not.toContain('tool-call');
    const last = out.length - 1;
    expect(String(out[last - 1].content)).toContain('<workspace note=');
    expect(JSON.stringify(out[last].content)).toContain('and G?');
  });
});

describe('power chord voicings', () => {
  it('offers the compact drop-D shape and the movable two-string shape', async () => {
    const { findVoicings } = await import('@/lib/theory/voicings');
    const { getTuning } = await import('@/lib/theory/instruments');
    const { parseChordSymbol } = await import('@/lib/theory/chords');
    const dropD = findVoicings(parseChordSymbol('D5')!, getTuning('guitar', 'dropD'), { limit: 6 }).map((v) => v.id);
    expect(dropD).toContain('0-0-0-x-x-x');
    const std = findVoicings(parseChordSymbol('G5')!, getTuning('guitar', 'standard'), { limit: 6 }).map((v) => v.id);
    expect(std.some((id) => id.startsWith('3-5-5') || id.startsWith('3-5-x'))).toBe(true);
  });
});

describe('chord_from_frets', () => {
  const run = async (frets: (number | null)[], ws: Partial<Workspace> = {}) => {
    const tools = buildTools(workspaceSchema.parse(ws));
    return (tools.chord_from_frets as any).execute({ frets }, { toolCallId: 't', messages: [] });
  };
  it('names open C, E minor and G', async () => {
    expect((await run([null, 3, 2, 0, 1, 0])).candidates[0].symbol).toBe('C');
    expect((await run([0, 2, 2, 0, 0, 0])).candidates[0].symbol).toBe('Em');
    expect((await run([3, 2, 0, 0, 0, 3])).candidates[0].symbol).toBe('G');
  });
  it('knows the ukulele and drop D', async () => {
    expect((await run([0, 0, 0, 3], { instrument: 'ukulele', tuning: 'standard' })).candidates[0].symbol).toBe('C');
    const d = await run([0, 0, 0, 2, 3, 2], { tuning: 'dropD' }); // drop D open + D shape
    expect(d.notes[0].note).toBe('D');
  });
  it('rejects the wrong number of strings and all-muted patterns', async () => {
    expect((await run([3, 2, 0, 0, 0])).error).toMatch(/6 strings/);
    expect((await run([null, null, null, null, null, 0])).error).toMatch(/two strings/);
  });
});

describe('a spent quota', () => {
  it('sits the model out for the longest cooldown', async () => {
    const { isQuota, recordFailure, orderByHealth, resetHealth, QUOTA_COOLDOWN_MS } = await import('@/lib/agent/health');
    resetHealth();
    expect(isQuota(new Error('Upstream quota is temporarily exhausted'))).toBe(true);
    expect(isQuota(Object.assign(new Error('x'), { statusCode: 400 }))).toBe(false);
    const now = 1_000_000;
    recordFailure('a', { retryAfterMs: QUOTA_COOLDOWN_MS }, now);
    expect(orderByHealth(['a', 'b'], now + 4 * 60_000)).toEqual(['b', 'a']);
    resetHealth();
  });
});
