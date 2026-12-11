import { findShapes } from '@/lib/coach/shapes';
import { getTuning } from '@/lib/theory/instruments';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { UIMessage } from 'ai';
import { runCoach } from '../../lib/agent/coach';
import { workspaceSchema } from '../../lib/agent/context';
import { resetHealth } from '../../lib/agent/health';
import { TASKS, type Trace } from './tasks';

const LIVE = process.env.LIVE === '1';
const MODELS = (process.env.EVAL_MODELS ?? '').split(',').filter(Boolean);
/** EVAL_TASKS=id,id runs only those tasks. */
const ONLY = (process.env.EVAL_TASKS ?? '').split(',').filter(Boolean);
const REPEAT = Number(process.env.EVAL_REPEAT ?? 1);
const chains = (MODELS.length ? MODELS.map((m) => [m]) : [undefined]).flatMap((c, i) => Array.from({ length: REPEAT }, (_, r) => ({ chain: c, run: r + 1, i })));
const results: any[] = [];
const OUT = '.goal-loop/eval-results.json';

function save() {
  mkdirSync('.goal-loop', { recursive: true });
  writeFileSync(OUT, JSON.stringify(results, null, 2));
}

async function trace(messages: UIMessage[], ws: object, models?: string[]): Promise<Trace & { model: string; ms: number; steps: number; guards: string[] }> {
  const t0 = Date.now();
  let model = '';
  const guards: string[] = [];
  const { result } = await runCoach({
    messages,
    workspace: workspaceSchema.parse(ws),
    models,
    onEvent: (e) => {
      if (e.type === 'model' && !model.split('+').includes(e.detail)) model = model ? `${model}+${e.detail}` : e.detail;
      if (e.type === 'guard') guards.push(String(e.detail).slice(0, 90));
      if (e.type === 'error' || e.type === 'fallback') guards.push(`${e.type}: ${String(e.detail).slice(0, 90)}`);
      if (process.env.EVAL_DEBUG && e.type !== 'model') process.stderr.write(`[${e.type}] ${String(e.detail).slice(0, 300)}\n`);
    },
  });
  const calls: Trace['calls'] = [];
  const steps = await result.steps;
  for (const s of steps) for (const tr of s.toolResults) calls.push({ name: tr.toolName, input: tr.input, output: tr.output });
  // Calls the browser answers (ask_user, offer_followups) have no result here; they still count as made.
  for (const s of steps) for (const tc of s.toolCalls) if (!s.toolResults.some((r) => r.toolCallId === tc.toolCallId)) calls.push({ name: tc.toolName, input: tc.input, output: undefined });
  // Calls the SDK refused before the tool ran (input that failed the schema) count as failed calls too.
  for (const s of steps) for (const p of (s.content ?? []) as Array<{ type: string; toolName?: string; input?: unknown; error?: unknown }>) if (p.type === 'tool-error') calls.push({ name: p.toolName ?? '?', input: p.input, output: { error: `refused: ${String((p.error as Error)?.cause ?? (p.error as Error)?.message ?? p.error).slice(-400)}` } });
  return { calls, text: steps.map((s) => s.text).join('\n'), lastText: steps[steps.length - 1]?.text ?? '', model, ms: Date.now() - t0, steps: steps.length, guards };
}

const asMessages = (turns: string[]): UIMessage[] =>
  turns.map((text, i) => ({ id: `m${i}`, role: i % 2 === 0 ? 'user' : 'assistant', parts: [{ type: 'text', text }] }));

describe.runIf(LIVE).concurrent('coach live eval', () => {
  beforeAll(() => {
    // Load .env without a dependency, only for live runs.
    if (!existsSync('.env')) return;
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  });
  // Each task starts with a clean circuit breaker, so one task's failures do not reorder models for others.
  beforeEach(() => resetHealth());

  for (const { chain, run } of chains) {
    for (const task of TASKS.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
      it(`${chain?.[0] ?? 'chain'} :: ${task.id} :: run ${run}`, async () => {
        let tr: Awaited<ReturnType<typeof trace>>;
        try {
          tr = await trace(task.messages ?? asMessages(task.turns ?? [task.prompt]), task.workspace ?? {}, chain);
        } catch (err) {
          results.push({ chain: chain?.[0] ?? 'default', task: task.id, run, pass: false, failed: ['threw'], text: String(err).slice(0, 300) });
          save();
          throw err;
        }
        const failed = task.checks.filter(([, fn]) => { try { return !fn(tr); } catch { return true; } }).map(([n]) => n);
        // Every task: any chord shape the coach writes must be the chord it names (checked by the engine).
        const wrongShapes = findShapes(tr.text, getTuning(task.workspace?.instrument ?? 'guitar', task.workspace?.tuning ?? 'standard')).filter((f) => f.verdict === 'mismatch');
        if (wrongShapes.length) failed.push(`wrong shape: ${wrongShapes.map((f) => `${f.claimed} as ${f.frets.map((x) => x ?? 'x').join('')} is ${f.actual}`).join('; ')}`);
        results.push({ chain: chain?.[0] ?? 'default', task: task.id, run, model: tr.model, ms: tr.ms, steps: tr.steps, guards: tr.guards, pass: failed.length === 0, failed, tools: tr.calls.map((c) => c.name + (c.output?.error ? '!' : '')), inputs: tr.calls.map((c) => `${c.name} ${JSON.stringify(c.input ?? {}).slice(0, 160)}`), errors: tr.calls.filter((c) => c.output?.error).map((c) => `${String(c.output.error).slice(0, 200)} <- ${JSON.stringify(c.input).slice(0, 300)}`), text: failed.length ? tr.text : tr.text.slice(0, 400) });
        save();
        expect(failed, tr.text.slice(0, 300)).toEqual([]);
      }, 180_000);
    }
  }
});
