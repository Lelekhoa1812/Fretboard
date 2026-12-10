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
