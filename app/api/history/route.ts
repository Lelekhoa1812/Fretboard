import { ipAddress, metric } from '@vercel/functions';
import { z } from 'zod';
import { allowShared } from '@/lib/server/rate-limit';
import { deleteConversations, historyConfigured, listConversations, saveConversation } from '@/lib/server/history-store';

export const maxDuration = 20;
const MAX_BYTES = 200_000;

const bodySchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().max(200),
  updated: z.number().int().positive(),
  messages: z.array(z.object({ id: z.string().max(100), role: z.enum(['user', 'assistant']), parts: z.array(z.object({ type: z.string().max(60) }).passthrough()).max(60) }).passthrough()).min(1).max(40),
});

const keyOf = (req: Request) => {
  const k = /^Bearer ([A-Za-z0-9_-]{32,100})$/.exec(req.headers.get('authorization') ?? '')?.[1];
  return k ?? null;
};

async function guard(req: Request) {
  if (!historyConfigured()) return Response.json({ error: 'Synced history is not set up on this server.' }, { status: 503 });
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!(await allowShared(`history:${ip}`))) return Response.json({ error: 'Too many requests.' }, { status: 429, headers: { 'Retry-After': '60' } });
  const key = keyOf(req);
  if (!key) return Response.json({ error: 'Missing device key.' }, { status: 401 });
  return key;
}

const fail = (op: string, err: unknown) => {
  metric('history.request', 1, { op, outcome: 'error' });
  console.error('history', op, err instanceof Error ? err.name : 'error');
  return Response.json({ error: 'Synced history is unavailable right now.' }, { status: 503 });
};

export async function GET(req: Request) {
  const g = await guard(req);
  if (typeof g !== 'string') return g;
  try {
    const conversations = await listConversations(g);
    metric('history.request', 1, { op: 'list', outcome: 'ok' });
    return Response.json({ conversations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail('list', e);
  }
}

export async function PUT(req: Request) {
  const g = await guard(req);
  if (typeof g !== 'string') return g;
  const raw = await req.text();
  if (raw.length > MAX_BYTES || raw.includes('data:image/')) return Response.json({ error: 'Conversation too large to sync.' }, { status: 413 });
  const parsed = bodySchema.safeParse((() => { try { return JSON.parse(raw); } catch { return null; } })());
  if (!parsed.success) return Response.json({ error: 'Invalid conversation.' }, { status: 400 });
  try {
    await saveConversation(g, parsed.data);
    metric('history.request', 1, { op: 'save', outcome: 'ok' });
    return Response.json({ ok: true });
  } catch (e) {
    return fail('save', e);
  }
}

export async function DELETE(req: Request) {
  const g = await guard(req);
  if (typeof g !== 'string') return g;
  const id = new URL(req.url).searchParams.get('id') ?? undefined;
  try {
    const deleted = await deleteConversations(g, id && id.length <= 100 ? id : undefined);
    metric('history.request', 1, { op: 'delete', outcome: 'ok' });
    return Response.json({ deleted });
  } catch (e) {
    return fail('delete', e);
  }
}
