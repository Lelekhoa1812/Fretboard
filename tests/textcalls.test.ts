import { describe, expect, it } from 'vitest';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { parseTextCall, recoverTextToolCalls } from '@/lib/agent/textcalls';

async function run(deltas: string[], tools = ['show_tab']) {
  const parts: LanguageModelV4StreamPart[] = [
    { type: 'text-start', id: 't' },
    ...deltas.map((d) => ({ type: 'text-delta' as const, id: 't', delta: d })),
    { type: 'text-end', id: 't' },
    { type: 'finish', usage: {} as never, finishReason: { unified: 'stop', raw: 'stop' } },
  ];
  const src = new ReadableStream<LanguageModelV4StreamPart>({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } });
  const out: LanguageModelV4StreamPart[] = [];
  const reader = src.pipeThrough(recoverTextToolCalls(new Set(tools))).getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; out.push(value); }
  const text = out.flatMap((p) => (p.type === 'text-delta' ? [p.delta] : [])).join('');
  const calls = out.flatMap((p) => (p.type === 'tool-call' ? [p] : []));
  const finish = out.find((p) => p.type === 'finish') as Extract<LanguageModelV4StreamPart, { type: 'finish' }>;
  return { text, calls, finish };
}

describe('tool calls written as text', () => {
  it('parse names, strings, numbers and JSON arrays', () => {
    const p = parseTextCall('show_tab<arg_key>title</arg_key><arg_value>Autumn Leaves</arg_value><arg_key>bpm</arg_key><arg_value>96</arg_value><arg_key>chords</arg_key><arg_value>[{"chord":"Am7"}]</arg_value>');
    expect(p?.toolName).toBe('show_tab');
    expect(JSON.parse(p!.input)).toEqual({ title: 'Autumn Leaves', bpm: 96, chords: [{ chord: 'Am7' }] });
  });
  it('become a real tool call, even split across deltas, and the text around them stays', async () => {
    const r = await run(['Building it.<tool_', 'call>show_tab<arg_key>title</arg_key><arg_val', 'ue>X</arg_value></tool_call> Done.']);
    expect(r.text).toBe('Building it. Done.');
    expect(r.calls).toHaveLength(1);
    expect(JSON.parse(r.calls[0].input)).toEqual({ title: 'X' });
    expect(r.finish.finishReason.unified).toBe('tool-calls');
  });
  it('recover a call cut off by the end of the reply', async () => {
    const r = await run(['Ok.<tool_call>show_tab<arg_key>title</arg_key><arg_value>Y']);
    expect(r.calls).toHaveLength(1);
    expect(JSON.parse(r.calls[0].input)).toEqual({ title: 'Y' });
  });
  it('drop a call to a tool the coach does not have, and leave ordinary text alone', async () => {
    const r = await run(['<tool_call>rm_rf<arg_key>p</arg_key><arg_value>/</arg_value></tool_call>Hi <b>there</b> a<t']);
    expect(r.calls).toHaveLength(0);
    expect(r.text).toBe('Hi <b>there</b> a<t');
    expect(r.finish.finishReason.unified).toBe('stop');
  });
});
