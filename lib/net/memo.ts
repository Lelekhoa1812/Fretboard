/**
 * A small in-memory cache for lookups on other sites (Songsterr, Ultimate Guitar). A warm server
 * instance answers a song asked for again at once, asks those sites less often, and two requests
 * for the same page at the same moment share one fetch. Only useful answers are kept: an empty or
 * failed lookup is tried again next time.
 */
const store = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const MAX = 300;

export async function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>, keep: (v: T) => boolean = (v) => v != null && !(Array.isArray(v) && v.length === 0)): Promise<T> {
  // Unit tests stub fetch globally: each gets its own answers (the cache's own tests set MEMO_TEST).
  if (process.env.VITEST && !process.env.LIVE && !process.env.MEMO_TEST) return fn();
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn()
    .then((v) => {
      if (keep(v)) {
        store.delete(key);
        store.set(key, { at: Date.now(), value: v });
        // Oldest first out.
        while (store.size > MAX) store.delete(store.keys().next().value as string);
      }
      return v;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** For tests. */
export function clearMemo() {
  store.clear();
  inflight.clear();
}
