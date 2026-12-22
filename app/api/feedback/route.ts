import { ipAddress, metric } from '@vercel/functions';
import { z } from 'zod';
import { allowShared } from '@/lib/server/rate-limit';
import { INSTRUCTIONS_VERSION } from '@/lib/agent/instructions';
import { REASONS } from '@/lib/coach/feedback';

/**
 * A thumbs up or down on a coach answer, with the reason when there is one.
 * It records only the verdict, never the conversation: the message id lets
 * whoever reads the logs match it to a run they can see; nothing personal is kept.
 */
const body = z
  .object({
    id: z.string().min(1).max(80),
    value: z.enum(['up', 'down']),
    reason: z.enum(REASONS).optional(),
  })
  .strict();

export async function POST(req: Request) {
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!(await allowShared(`feedback:${ip}`))) return Response.json({ error: 'Too many requests' }, { status: 429, headers: { 'Retry-After': '60' } });
  if (Number(req.headers.get('content-length') ?? 0) > 1000) return Response.json({ error: 'Too large' }, { status: 413 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Bad feedback' }, { status: 400 });
  const { id, value, reason } = parsed.data;
  console.info('[feedback]', JSON.stringify({ id, value, reason: reason ?? null, version: INSTRUCTIONS_VERSION }));
  metric('coach.feedback', 1, { value, reason: reason ?? 'none' });
  return new Response(null, { status: 204 });
}
