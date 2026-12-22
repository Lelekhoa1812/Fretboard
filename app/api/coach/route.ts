import { failureMessage, timeoutAsError } from '@/lib/agent/timeout';
import { createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from 'ai';
import { looksLikeTab } from '@/lib/music/tab';
import { ipAddress, metric, waitUntil } from '@vercel/functions';
import { createHash } from 'node:crypto';
import { historyConfigured } from '@/lib/server/history-store';
import { appendChunks, endStream, startStream, streamCancelled, validStreamKey } from '@/lib/server/stream-store';
import { trackRun } from '@/lib/server/runs';
import { loadOutage, outageSnapshot, saveOutage } from '@/lib/server/outage-store';
import { z } from 'zod';
import { runCoach } from '@/lib/agent/coach';
import { answeredQuestion } from '@/lib/agent/ask';
import { dropOldImages, imagesAllowed } from '@/lib/server/image';
import { workspaceSchema } from '@/lib/agent/context';
import { coachModelChain, MissingConfigError } from '@/lib/agent/models';
import { chainDown } from '@/lib/agent/health';
import { coachGate, GateFullError } from '@/lib/server/gate';
import { allowShared } from '@/lib/server/rate-limit';

export const maxDuration = 120;

// Parts are checked loosely here (the SDK validates their shape when it
// converts them); the byte cap below bounds what any request can cost.
const partSchema = z
  .object({ type: z.string().max(60), text: z.string().max(16_000).optional() })
  .passthrough();

const bodySchema = z.object({
  messages: z
    .array(z.object({ id: z.string().max(100), role: z.enum(['user', 'assistant']), parts: z.array(partSchema).max(60) }).passthrough())
    .min(1)
    .max(40),
  workspace: workspaceSchema.default({ instrument: 'guitar', tuning: 'standard', accidentals: 'flats', view: 'chords' }),
});

const MAX_USER_CHARS = 4000;
// A pasted tab (several string rows like e|--0--3--|) may be a whole piece.
const MAX_TAB_CHARS = 16000;
const isTab = looksLikeTab;
const MAX_BODY_BYTES = 96_000;
// One downscaled photo is allowed on the latest message only, so the cap is higher then.
const MAX_BODY_BYTES_WITH_IMAGE = 260_000;

export async function POST(req: Request) {
  const started = Date.now();
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!(await allowShared(ip))) {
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
  // The one time the latest message is the coach's: the user has just answered its question card.
  const answering = last.role === 'assistant' && answeredQuestion({ messages: [last as unknown as UIMessage] });
  if (last.role !== 'user' && !answering) {
    return Response.json({ error: 'The last message must come from you.' }, { status: 400 });
  }
  // Images: only on the latest message, at most one, and only small image data URLs.
  dropOldImages(body.messages);
  if (!imagesAllowed(last.parts)) {
    return Response.json({ error: 'Attach one small photo (JPEG, PNG or WebP).' }, { status: 400 });
  }
  // Nothing typed and no photo: there is nothing to answer, so no model is asked.
  if (!answering && !lastText.trim() && !last.parts.some((p) => p.type === 'file')) {
    return Response.json({ error: 'Type a question first.' }, { status: 400 });
  }
  if (lastText.length > (isTab(lastText) ? MAX_TAB_CHARS : MAX_USER_CHARS)) {
    return Response.json({ error: isTab(lastText) ? `A pasted tab can be up to ${MAX_TAB_CHARS} characters; paste one section at a time.` : `Messages are limited to ${MAX_USER_CHARS} characters.` }, { status: 400 });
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
  // A client that sends a stream key wants to be able to come back to its answer, so the run
  // is no longer tied to the connection: it ends when it finishes or Stop is pressed.
  const rawKey = req.headers.get('x-stream-key');
  const resumable = historyConfigured() && validStreamKey(rawKey);
  const streamId = resumable ? createHash('sha256').update(rawKey).digest('hex') : null;
  const run = new AbortController();
  let untrack = () => {};
  if (streamId) {
    untrack = trackRun(streamId, run);
    run.signal.addEventListener('abort', done, { once: true });
    // A slow database delays the answer by a second at most; the answer itself does not need it.
    await Promise.race([startStream(streamId).catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
  } else {
    req.signal.addEventListener('abort', done, { once: true });
  }

  // An outage another instance saw already applies here (bounded wait; skipped without a database).
  const chain = coachModelChain();
  await loadOutage(chain);
  const outageBefore = outageSnapshot(chain);
  const shareOutage = () => waitUntil(saveOutage(chain, outageBefore));

  try {
    let model = '';
    const { result } = await runCoach({
      messages: body.messages as UIMessage[],
      workspace: body.workspace,
      abortSignal: streamId ? run.signal : req.signal,
      onEvent: (e) => {
        if (e.type === 'model') model = e.detail;
        if (e.type === 'fallback') console.warn('[coach] fallback', e.detail);
        // A provider error chunk mid-stream does not end the run, so it does not release the slot.
        if (e.type === 'error') console.error('[coach] error', e.detail);
        if (e.type === 'abort') done();
        if (e.type === 'history') console.warn('[coach] history', e.detail);
        if (e.type === 'guard') {
          // An app check caught the answer: a recital of the instructions, a wrong shape, a claim with no action.
          const kind = /stream cut/.test(e.detail) ? 'cut' : /recited/.test(e.detail) ? 'leak' : /shapes/.test(e.detail) ? 'shape' : /no display/.test(e.detail) ? 'claim' : /wrote no answer/.test(e.detail) ? 'silent' : 'facts';
          console.warn('[coach] guard', kind);
          metric('coach.guard', 1, { kind });
        }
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
      consumeSseStream: streamId
        ? ({ stream }) => {
            // Keeps reading after the client is gone, so the answer completes and can be replayed.
            const job = (async () => {
              const reader = stream.getReader();
              let buf: string[] = [];
              let last = Date.now();
              // While the coach is thinking nothing is written, so Stop pressed on another instance is asked about.
              const watch = setInterval(() => {
                if (Date.now() - last < 2000) return;
                streamCancelled(streamId).then((stopped) => stopped && run.abort(), () => {});
              }, 2500);
              try {
                for (;;) {
                  const { value, done: end } = await reader.read();
                  if (value) buf.push(value);
                  if (end || Date.now() - last > 200) {
                    if (await appendChunks(streamId, buf, end).catch(() => false)) run.abort();
                    buf = [];
                    last = Date.now();
                  }
                  if (end) break;
                }
              } catch {
                await endStream(streamId).catch(() => {});
              } finally {
                clearInterval(watch);
                untrack();
              }
            })();
            waitUntil(job);
          }
        : undefined,
      stream: timeoutAsError(toUIMessageStream({
        stream: result.stream,
        originalMessages: body.messages as UIMessage[],
        sendReasoning: false,
        // Fires on every ending: finish, abort, timeout and the client cancelling the body.
        onEnd: () => {
          done();
          shareOutage();
        },
        messageMetadata: ({ part }) => {
          if (part.type === 'finish') return { model, ms: Date.now() - started };
          return undefined;
        },
        onError: (error) => {
          metric('coach.request', 1, { outcome: 'error' });
          console.error('[coach] stream error', error);
          return failureMessage(chainDown(chain));
        },
      }), () => (streamId ? run.signal : req.signal).aborted, (reason) => {
        metric('coach.request', 1, { outcome: 'timeout' });
        console.warn('[coach] timed out', reason);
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

