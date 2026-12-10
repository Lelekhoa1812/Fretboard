import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { runCoach } from '../../lib/agent/coach';
import { workspaceSchema } from '../../lib/agent/context';
import { TASKS, type Trace } from './tasks';

// Load .env without a dependency.
for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const MODELS = (process.env.EVAL_MODELS ?? '').split(',').filter(Boolean);
const REPEAT = Number(process.env.EVAL_REPEAT ?? 1);
const chains = (MODELS.length ? MODELS.map((m) => [m]) : [undefined]).flatMap((c) => Array.from({ length: REPEAT }, () => c));
const results: any[] = [];

async function trace(prompt: string, ws: object, models?: string[]): Promise<Trace & { model: string; ms: number }> {
  const t0 = Date.now();
  let model = '';
  const { result } = await runCoach({
    messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: prompt }] }],
    workspace: workspaceSchema.parse(ws),
    models,
    onEvent: (e) => { if (e.type === 'model' && !model.split('+').includes(e.detail)) model = model ? `${model}+${e.detail}` : e.detail; },
  });
  const calls: Trace['calls'] = [];
  const steps = await result.steps;
  for (const s of steps) {
    for (const tr of s.toolResults) calls.push({ name: tr.toolName, input: tr.input, output: tr.output });
  }
  return { calls, text: steps.map((s) => s.text).join('\n'), model, ms: Date.now() - t0, steps: steps.length } as any;
}

describe.runIf(process.env.LIVE === '1').concurrent('coach live eval', () => {
  for (const chain of chains) {
    for (const task of TASKS) {
      it(`${chain?.[0] ?? 'chain'} :: ${task.id} #${Math.random().toString(36).slice(2, 6)}`, async () => {
        let tr: Awaited<ReturnType<typeof trace>>;
        try {
          tr = await trace(task.prompt, task.workspace ?? {}, chain);
        } catch (err) {
          results.push({ chain: chain?.[0] ?? 'default', task: task.id, model: '', ms: 0, steps: 0, pass: false, failed: ['threw'], tools: [], text: String(err).slice(0, 300) });
          writeFileSync('.goal-loop/eval-results.json', JSON.stringify(results, null, 2));
          throw err;
        }
        const failed = task.checks.filter(([, fn]) => { try { return !fn(tr); } catch { return true; } }).map(([n]) => n);
        results.push({ chain: chain?.[0] ?? 'default', task: task.id, model: tr.model, ms: tr.ms, steps: (tr as any).steps, pass: failed.length === 0, failed, tools: tr.calls.map((c) => c.name + (c.output?.error ? '!' : '')), text: tr.text.slice(0, 400) });
        mkdirSync('.goal-loop', { recursive: true });
        writeFileSync('.goal-loop/eval-results.json', JSON.stringify(results, null, 2));
        expect(failed, tr.text.slice(0, 300)).toEqual([]);
      }, 180_000);
    }
  }
});
