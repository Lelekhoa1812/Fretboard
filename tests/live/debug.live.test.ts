import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { runCoach } from '../../lib/agent/coach';
for (const line of readFileSync('.env', 'utf8').split('\n')) { const m = /^([A-Z_]+)=(.*)$/.exec(line.trim()); if (m) process.env[m[1]] = m[2]; }
it.runIf(process.env.DEBUG_LIVE === '1')('debug', async () => {
  const out: string[] = [];
  const { result } = await runCoach({
    messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: process.env.Q ?? 'How do I play a Bm barre chord? Put it on my fretboard.' }] }],
    workspace: { instrument: 'guitar', tuning: 'standard', accidentals: 'flats', view: 'chords', focus: 'Cmaj7, voicing x-3-2-0-0-0' },
    models: (process.env.M ?? 'mistral/ministral-14b-2512').split(','),
    onEvent: (e) => out.push('EVENT ' + e.type + ' ' + e.detail),
  });
  for await (const p of result.stream) {
    if (p.type === 'text-delta') out.push('T:' + p.text);
    else if (!['tool-input-delta','reasoning-delta','text-start','text-end'].includes(p.type)) out.push('PART ' + p.type + ' ' + JSON.stringify(p).slice(0, 400));
  }
  writeFileSync('.goal-loop/debug.txt', out.join('\n'));
}, 200000);
