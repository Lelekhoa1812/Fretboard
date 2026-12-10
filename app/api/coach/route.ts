import { createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from 'ai';
import { ipAddress, metric } from '@vercel/functions';
import { z } from 'zod';
import { runCoach } from '@/lib/agent/coach';
import { workspaceSchema } from '@/lib/agent/context';
import { MissingConfigError } from '@/lib/agent/models';
import { coachGate, GateFullError } from '@/lib/server/gate';
import { allow } from '@/lib/server/rate-limit';

export const maxDuration = 120;

// Parts are checked loosely here (the SDK validates their shape when it
// converts them); the byte cap below bounds what any request can cost.
const partSchema = z
  .object({ type: z.string().max(60), text: z.string().max(8000).optional() })
  .passthrough();

const bodySchema = z.object({
  messages: z
    .array(z.object({ id: z.string().max(100), role: z.enum(['user', 'assistant']), parts: z.array(partSchema).max(60) }).passthrough())
    .min(1)
    .max(40),
  workspace: workspaceSchema.default({ instrument: 'guitar', tuning: 'standard', accidentals: 'flats', view: 'chords' }),
});

const MAX_USER_CHARS = 4000;
const MAX_BODY_BYTES = 96_000;
// One downscaled photo is allowed on the latest message only, so the cap is higher then.
const MAX_BODY_BYTES_WITH_IMAGE = 260_000;
const MAX_IMAGE_CHARS = 180_000;
const IMAGE_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export async function POST(req: Request) {
  const started = Date.now();
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!allow(ip)) {
    metric('coach.request', 1, { outcome: 'rate_limited' });
    return Response.json(
      { error: 'Too many requests. Wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES_WITH_IMAGE) {
    return Response.json({ error: 'This conversation is too long. Start a new one to keep going.' }, { status: 413 });
  }
  let body: z.infer<typeof bodySchema>;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES_WITH_IMAGE || (raw.length > MAX_BODY_BYTES && !raw.includes('data:image/'))) {
      return Response.json({ error: 'This conversation is too long. Start a new one to keep going.' }, { status: 413 });
    }
    body = bodySchema.parse(JSON.parse(raw));
  } catch {
    return Response.json({ error: 'The request was not in the expected format.' }, { status: 400 });
  }

  const last = body.messages[body.messages.length - 1];
  const lastText = (last.parts as Array<{ type?: string; text?: string }>)
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('');
  if (last.role !== 'user') {
    return Response.json({ error: 'The last message must come from you.' }, { status: 400 });
  }
  // Images: only on the latest message, at most one, and only small image data URLs.
  // Older turns drop theirs (the coach has already read them, and they cost tokens).
  for (const m of body.messages.slice(0, -1)) m.parts = m.parts.filter((p) => p.type !== 'file');
  const files = last.parts.filter((p) => p.type === 'file') as Array<{ url?: unknown; mediaType?: unknown }>;
  if (files.length > 1 || files.some((f) => typeof f.url !== 'string' || f.url.length > MAX_IMAGE_CHARS || !IMAGE_URL.test(f.url))) {
    return Response.json({ error: 'Attach one small photo (JPEG, PNG or WebP).' }, { status: 400 });
  }
  if (lastText.length > MAX_USER_CHARS) {
    return Response.json({ error: `Messages are limited to ${MAX_USER_CHARS} characters.` }, { status: 400 });
  }

  // Wait for a slot; the slot is released when the run ends, fails or the client leaves.
  let release: () => void;
  try {
    release = await coachGate.acquire(req.signal);
  } catch (err) {
    if (err instanceof GateFullError) {
      metric('coach.request', 1, { outcome: 'busy' });
      return Response.json(
        { error: 'The coach is busy with other players right now. Try again in half a minute.' },
        { status: 503, headers: { 'Retry-After': '30' } },
      );
    }
    throw err;
  }
  const safety = setTimeout(release, (maxDuration + 10) * 1000);
  const done = () => {
    clearTimeout(safety);
    release();
  };
  if (req.signal.aborted) {
    done();
    return new Response(null, { status: 499 });
  }
  req.signal.addEventListener('abort', done, { once: true });

  try {
    let model = '';
    const { result } = await runCoach({
      messages: body.messages as UIMessage[],
      workspace: body.workspace,
      abortSignal: req.signal,
      onEvent: (e) => {
        if (e.type === 'model') model = e.detail;
        if (e.type === 'fallback') console.warn('[coach] fallback', e.detail);
        // A provider error chunk mid-stream does not end the run, so it does not release the slot.
        if (e.type === 'error') console.error('[coach] error', e.detail);
        if (e.type === 'abort') done();
        if (e.type === 'history') console.warn('[coach] history', e.detail);
        if (e.type === 'call') {
          const c = JSON.parse(e.detail) as { model: string; ttfoMs: number | null; responseMs: number; inTokens?: number; outTokens?: number };
          if (c.ttfoMs != null) metric('coach.ttfo_ms', c.ttfoMs, { model: c.model || 'none' });
          metric('coach.call_ms', c.responseMs, { model: c.model || 'none' });
          if (c.inTokens) metric('coach.input_tokens', c.inTokens, { model: c.model || 'none' });
        }
        if (e.type === 'end') {
          done();
          console.info('[coach] end', e.detail);
          metric('coach.latency_ms', Date.now() - started, { model: model || 'none' });
          metric('coach.request', 1, { outcome: 'ok', model: model || 'none' });
        }
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: body.messages as UIMessage[],
        sendReasoning: false,
        // Fires on every ending: finish, abort, timeout and the client cancelling the body.
        onEnd: () => done(),
        messageMetadata: ({ part }) => {
          if (part.type === 'finish') return { model, ms: Date.now() - started };
          return undefined;
        },
        onError: (error) => {
          metric('coach.request', 1, { outcome: 'error' });
          console.error('[coach] stream error', error);
          return 'The coach could not reach a model just now. Your message is kept; try sending it again.';
        },
      }),
    });
  } catch (err) {
    done();
    if (err instanceof MissingConfigError) {
      return Response.json({ error: 'The coach is not configured on this server.' }, { status: 503 });
    }
    console.error('[coach] failed', err);
    return Response.json({ error: 'The coach could not start. Try again.' }, { status: 500 });
  }
}
