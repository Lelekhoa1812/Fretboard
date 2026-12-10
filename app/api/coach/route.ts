import { createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from 'ai';
import { metric } from '@vercel/functions';
import { z } from 'zod';
import { runCoach } from '@/lib/agent/coach';
import { workspaceSchema } from '@/lib/agent/context';
import { MissingConfigError } from '@/lib/agent/models';
import { allow } from '@/lib/server/rate-limit';

export const maxDuration = 120;

const bodySchema = z.object({
  messages: z
    .array(z.object({ id: z.string().max(100), role: z.enum(['user', 'assistant']), parts: z.array(z.any()).max(60) }).passthrough())
    .min(1)
    .max(40),
  workspace: workspaceSchema.default({ instrument: 'guitar', tuning: 'standard', accidentals: 'flats', view: 'chords' }),
});

const MAX_USER_CHARS = 4000;

export async function POST(req: Request) {
  const started = Date.now();
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
  if (!allow(ip)) {
    metric('coach.request', 1, { outcome: 'rate_limited' });
    return Response.json(
      { error: 'Too many requests. Wait a minute and try again.' },
      { status: 429, headers: { 'Retry-After': '60' } },
    );
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await req.json());
  } catch {
    return Response.json({ error: 'The request was not in the expected format.' }, { status: 400 });
  }

  const last = body.messages[body.messages.length - 1];
  const lastText = (last.parts as Array<{ type?: string; text?: string }>)
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('');
  if (last.role !== 'user' || lastText.length > MAX_USER_CHARS) {
    return Response.json({ error: `Messages are limited to ${MAX_USER_CHARS} characters.` }, { status: 400 });
  }

  try {
    let model = '';
    const { result } = await runCoach({
      messages: body.messages as UIMessage[],
      workspace: body.workspace,
      abortSignal: req.signal,
      onEvent: (e) => {
        if (e.type === 'model') model = e.detail;
        if (e.type === 'fallback') console.warn('[coach] fallback', e.detail);
        if (e.type === 'error') console.error('[coach] error', e.detail);
        if (e.type === 'end') {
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
    if (err instanceof MissingConfigError) {
      return Response.json({ error: 'The coach is not configured on this server.' }, { status: 503 });
    }
    console.error('[coach] failed', err);
    return Response.json({ error: 'The coach could not start. Try again.' }, { status: 500 });
  }
}
