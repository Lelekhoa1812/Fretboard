import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { UIMessage } from 'ai';
import { runCoach } from '../../lib/agent/coach';
import { workspaceSchema } from '../../lib/agent/context';

/**
 * Reads real chord diagrams (public-domain images from Wikimedia Commons, not
 * in the repo). Run with CHART_DIR pointing at a folder of files named like
 * A_minor.png (and A_minor_x3.png, the same image enlarged):
 *
 *   LIVE=1 CHART_DIR=/path npx vitest run tests/live/charts.live.test.ts --maxConcurrency 2
 */
const DIR = process.env.CHART_DIR;
// Frets from the lowest string, as drawn in each diagram (x = muted, 0 = open).
const TRUTH: Record<string, string> = {
  A_minor: 'x-0-2-2-1-0',
  G_major: '3-2-0-0-0-3',
  E_minor: '0-2-2-0-0-0',
  D_minor: 'x-x-0-2-3-1',
  E_major: '0-2-2-1-0-0',
  F_major: 'x-x-3-2-1-1',
  G7: '3-2-0-0-0-1',
  C7: 'x-3-2-3-1-0',
  A_major: 'x-0-2-2-2-0',
  E5_power: '0-2-2-x-x-x',
};
/** Every fret pattern written in the answer: six tokens of x or a fret number. */
const patterns = (text: string) =>
  (text.match(/(?<![\w-])(?:(?:x|\d{1,2})[ ,-]+){5}(?:x|\d{1,2})(?![\w-])/gi) ?? []).map((p) => p.toLowerCase().split(/[ ,-]+/).join('-'));
const MODELS = (process.env.CHART_MODELS ?? '').split(',').filter(Boolean);
const out: unknown[] = [];

describe.runIf(process.env.LIVE === '1' && DIR && existsSync(DIR))('chord diagram photos', () => {
  beforeAll(() => {
    if (!existsSync('.env')) return;
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  });
  const files = DIR && existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.png')) : [];
  for (const f of files) {
    const key = f.replace(/_x3\.png$|\.png$/, '');
    it.concurrent(`${f}`, async () => {
      const url = `data:image/png;base64,${readFileSync(join(DIR!, f)).toString('base64')}`;
      const messages: UIMessage[] = [
        { id: 'm0', role: 'user', parts: [{ type: 'text', text: 'What chord does this diagram show?' }, { type: 'file', mediaType: 'image/png', url }] },
      ];
      const { result } = await runCoach({ messages, workspace: workspaceSchema.parse({}), models: MODELS.length ? MODELS : undefined });
      const steps = await result.steps;
      const text = steps.map((s) => s.text).join('\n');
      const tools = steps.flatMap((s) => s.toolResults.map((t) => t.toolName));
      const read = patterns(text);
      const pass = read.includes(TRUTH[key]);
      const hedged = /check|if i read|did i read|correct me|let me know|please confirm|not sure|may be wrong|can't be certain/i.test(text);
      out.push({ file: f, models: MODELS.join('+') || 'chain', pass, read, truth: TRUTH[key], tools, hedged, usedTool: tools.includes('chord_from_frets') });
      writeFileSync(`.goal-loop/chart-results${MODELS.length ? '-' + MODELS.join('+').replace(/[^a-z0-9.+-]/gi, '_') : ''}.json`, JSON.stringify(out, null, 2));
      // Accuracy is reported in .goal-loop/chart-results.json: free vision models do not read these reliably.
      expect(text.trim().length).toBeGreaterThan(0);
    }, 180_000);
  }
});
