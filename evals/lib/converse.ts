/**
 * Talks to a running app the way the chat panel does: the whole conversation so far goes up with each turn,
 * the answer streams back, and the words and tool calls are collected. Used by the multi-turn evals.
 */
export interface ToolRun { name: string; input: unknown; output?: unknown }
export interface Reply { text: string; tools: ToolRun[]; error?: string; ms: number; reviews?: string[] }
export interface Say { role: 'user' | 'assistant'; text: string }

export type Workspace = Record<string, unknown>;

export async function converse(base: string, history: Say[], workspace: Workspace): Promise<Reply> {
  const t0 = Date.now();
  const res = await fetch(`${base}/api/coach`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      messages: history.map((m, i) => ({ id: `m${i}`, role: m.role, parts: [{ type: 'text', text: m.text }] })),
      workspace,
    }),
  });
  if (!res.ok || !res.body) return { text: '', tools: [], error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`, ms: Date.now() - t0 };
  const reply: Reply = { text: '', tools: [], ms: 0 };
  const byId = new Map<string, ToolRun>();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let p: Record<string, unknown>;
      try { p = JSON.parse(data); } catch { continue; }
      if (p.type === 'text-start' && reply.text && !reply.text.endsWith('\n')) reply.text += '\n\n';
      else if (p.type === 'steering-message') (reply.reviews ??= []).push(((p.parts as Array<{ text?: string }> | undefined) ?? []).map((x) => x.text ?? '').join(' ').slice(0, 600));
      else if (p.type === 'text-delta') reply.text += String(p.delta ?? '');
      else if (p.type === 'tool-input-available') {
        const t = { name: String(p.toolName), input: p.input };
        byId.set(String(p.toolCallId), t);
        reply.tools.push(t);
      } else if (p.type === 'tool-output-available') {
        const t = byId.get(String(p.toolCallId));
        if (t) t.output = p.output;
      } else if (p.type === 'error') reply.error = String(p.errorText ?? 'stream error');
    }
  }
  reply.ms = Date.now() - t0;
  return reply;
}

/** Sentences in a spoken-style answer, counting a list item or a line as its own. */
export function sentences(text: string): string[] {
  return text
    .replace(/\b(No|Nos|Op|Dr|Mr|Mrs|Ms|St|vs|e\.g|i\.e)\./g, '$1')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /[A-Za-z0-9]/.test(s));
}

/** Content words shared between two answers, as a share of the shorter one (1 means one repeats the other). */
export function overlap(a: string, b: string): number {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z♯♭#]{4,}/g) ?? []);
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.min(wa.size, wb.size);
}

/** Questions the coach put to the learner in its words (a card's questions are not counted). */
export function questions(text: string): string[] {
  return sentences(text).filter((s) => s.endsWith('?'));
}
