import { ipAddress, metric } from '@vercel/functions';
import { z } from 'zod';
import { freeRouterConfig, transcribe } from '@/lib/voice/stt-server';
import { allowShared } from '@/lib/server/rate-limit';

export const maxDuration = 60;

// 16 kHz 16-bit mono is 32 kB a second; 45 s of speech base64-encoded is about 1.9 MB.
const MAX_BYTES = 2_000_000;
const bodySchema = z.object({ audio: z.string().min(100).max(MAX_BYTES), lang: z.string().max(20).optional() });

/**
 * Speech to text for hands-free mode, used when the browser has no speech
 * recognition of its own. The audio is transcribed and not stored.
 */
export async function POST(req: Request) {
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!(await allowShared(`stt:${ip}`))) return Response.json({ error: 'Too many requests. Wait a minute and try again.' }, { status: 429, headers: { 'Retry-After': '60' } });
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 1000) return Response.json({ error: 'That recording is too long.' }, { status: 413 });
  if (!freeRouterConfig()) return Response.json({ error: 'Speech recognition is not configured.' }, { status: 503 });
  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return Response.json({ error: 'The request was not in the expected format.' }, { status: 400 });
  }
  if (!/^UklGR/.test(body.audio)) return Response.json({ error: 'Send 16-bit WAV audio.' }, { status: 415 });
  const started = Date.now();
  const out = await transcribe(body.audio, { lang: body.lang, signal: req.signal });
  metric('voice.stt_ms', Date.now() - started, { outcome: out.ok ? 'ok' : 'error', model: out.model ?? 'none' });
  if (!out.ok) return Response.json({ error: 'Speech recognition is unavailable right now. Type your question instead.' }, { status: 502 });
  return Response.json({ text: out.text, model: out.model, ms: Date.now() - started });
}
