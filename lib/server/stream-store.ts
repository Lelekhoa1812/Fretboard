import { fretboardDb } from './history-store';

/**
 * A short-lived replay buffer for one coach response, so a client that reloads
 * or loses its connection mid-answer can pick the answer up again. Chunks are
 * the SSE strings the response already sent. Keyed by a SHA-256 of a random
 * per-request key; documents expire after ten minutes.
 */
interface StreamDoc {
  _id: string;
  chunks: string[];
  bytes: number;
  done: boolean;
  /** Stop was pressed; the instance running the answer sees it on its next write. */
  cancelled?: boolean;
  expiresAt: Date;
}

const TTL_MS = 10 * 60_000;
const MAX_BYTES = 1_000_000;
const g = globalThis as unknown as { fretboardStreamIdx?: boolean };

async function col() {
  const c = fretboardDb().collection<StreamDoc>('streams');
  if (!g.fretboardStreamIdx) {
    await c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    g.fretboardStreamIdx = true;
  }
  return c;
}

export const validStreamKey = (k: string | null): k is string => !!k && /^[A-Za-z0-9_-]{32,100}$/.test(k);

export async function startStream(id: string) {
  const c = await col();
  await c.updateOne({ _id: id }, { $set: { chunks: [], bytes: 0, done: false, cancelled: false, expiresAt: new Date(Date.now() + TTL_MS) } }, { upsert: true });
}

/** Adds to the replay. Returns true when Stop was pressed, on this instance or another. */
export async function appendChunks(id: string, chunks: string[], done = false): Promise<boolean> {
  if (!chunks.length && !done) return false;
  const c = await col();
  const add = chunks.reduce((n, x) => n + x.length, 0);
  const update: Record<string, unknown> = { $set: { expiresAt: new Date(Date.now() + TTL_MS), ...(done ? { done: true } : {}) } };
  // Past the byte cap the replay is cut short; the live response is unaffected.
  const now = await c.findOne({ _id: id }, { projection: { bytes: 1, cancelled: 1 } });
  if (now && now.bytes < MAX_BYTES && chunks.length) Object.assign(update, { $push: { chunks: { $each: chunks } }, $inc: { bytes: add } });
  await c.updateOne({ _id: id }, update);
  return !!now?.cancelled;
}

/** Stop pressed on an instance that is not running the answer: leave word for the one that is. */
export async function cancelStream(id: string) {
  const c = await col();
  await c.updateOne({ _id: id, done: false }, { $set: { cancelled: true } });
}

export async function streamCancelled(id: string): Promise<boolean> {
  const c = await col();
  return !!(await c.findOne({ _id: id }, { projection: { cancelled: 1 } }))?.cancelled;
}

export async function readStream(id: string, from: number): Promise<{ chunks: string[]; done: boolean } | null> {
  const c = await col();
  const d = await c.findOne({ _id: id }, { projection: { chunks: { $slice: [from, 400] }, done: 1 } });
  return d ? { chunks: d.chunks, done: d.done } : null;
}

export async function endStream(id: string) {
  await appendChunks(id, [], true);
}
