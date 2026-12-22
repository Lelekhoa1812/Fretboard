import { createHmac } from 'node:crypto';
import { fretboardDb, historyConfigured } from './history-store';

/**
 * Best-effort per-instance limiter so one client cannot drain the shared
 * FreeRouter quota. Fluid Compute reuses instances, so this catches bursts;
 * it is not a global limit.
 */
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = Number(process.env.COACH_RATE_PER_MINUTE ?? 20);
const hits = new Map<string, number[]>();

export function allow(key: string, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1] > WINDOW_MS) hits.delete(k);
  return true;
}

/**
 * The same limit across every server instance, counted in the app's database when there is one.
 * This instance's own count answers first, so a burst never reaches the database. The address is
 * stored only as a keyed hash, in a counter that expires two minutes later. If the database is
 * slow or away the request is let through on the local count: a limiter must not be an outage.
 */
interface LimitDoc {
  _id: string;
  n: number;
  expiresAt: Date;
}
const SHARED_WAIT_MS = 400;
const g = globalThis as unknown as { fretboardLimitIdx?: Promise<unknown> };

export async function allowShared(key: string, now = Date.now()): Promise<boolean> {
  if (!allow(key, now)) return false;
  if (!historyConfigured()) return true;
  const id = `${createHmac('sha256', process.env.MONGODB_URI!).update(key).digest('hex').slice(0, 40)}:${Math.floor(now / WINDOW_MS)}`;
  const count = async () => {
    const c = fretboardDb().collection<LimitDoc>('limits');
    g.fretboardLimitIdx ??= c.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(() => (g.fretboardLimitIdx = undefined));
    const d = await c.findOneAndUpdate({ _id: id }, { $inc: { n: 1 }, $setOnInsert: { expiresAt: new Date(now + 2 * WINDOW_MS) } }, { upsert: true, returnDocument: 'after' });
    return (d?.n ?? 1) <= MAX_PER_WINDOW;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([count(), new Promise<boolean>((r) => (timer = setTimeout(() => r(true), SHARED_WAIT_MS)))]);
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}
