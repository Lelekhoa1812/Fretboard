import { createHash } from 'node:crypto';
import { allow } from '@/lib/server/rate-limit';
import { historyConfigured } from '@/lib/server/history-store';
import { cancelStream, readStream, validStreamKey } from '@/lib/server/stream-store';
import { cancelRun } from '@/lib/server/runs';
import { ipAddress } from '@vercel/functions';

export const maxDuration = 120;
const hash = (k: string) => createHash('sha256').update(k).digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Replays the response stored for a key, then follows it until it ends. 204 means nothing to resume. */
export async function GET(req: Request) {
  const key = req.headers.get('x-stream-key');
  if (!historyConfigured() || !validStreamKey(key)) return new Response(null, { status: 204 });
  if (!allow(`stream:${ipAddress(req) ?? 'local'}`)) return new Response(null, { status: 429, headers: { 'Retry-After': '30' } });
  const id = hash(key);
  const first = await readStream(id, 0).catch(() => null);
  if (!first) return new Response(null, { status: 204 });

  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(ctl) {
      let sent = 0;
      let cur: { chunks: string[]; done: boolean } | null = first;
      const until = Date.now() + 100_000;
      try {
        while (cur && !req.signal.aborted) {
          for (const c of cur.chunks) ctl.enqueue(enc.encode(c));
          sent += cur.chunks.length;
          if (cur.done && cur.chunks.length < 400) break;
          if (Date.now() > until) break;
          if (!cur.chunks.length) await sleep(250);
          cur = await readStream(id, sent);
        }
      } catch {
        /* the reader went away or the store failed: end the replay */
      }
      try {
        ctl.close();
      } catch {
        /* already closed */
      }
    },
  });
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'x-vercel-ai-ui-message-stream': 'v1' },
  });
}

/** Stop pressed: abort the run this key started here, or leave word for the instance that is running it. */
export async function DELETE(req: Request) {
  const key = req.headers.get('x-stream-key');
  if (validStreamKey(key) && !cancelRun(hash(key)) && historyConfigured() && allow(`stop:${ipAddress(req) ?? 'local'}`)) {
    await cancelStream(hash(key)).catch(() => {});
  }
  return new Response(null, { status: 204 });
}
