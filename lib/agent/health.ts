/**
 * Per-model circuit breaker shared by every request on this instance.
 *
 * Free upstreams fail in streaks (quota windows, overloaded providers). When a
 * model fails, it cools down with exponential backoff, honouring Retry-After
 * when the gateway sends one, and the chain tries healthy models first. A
 * cooled model is still tried last, so the coach never refuses to answer just
 * because every model failed recently.
 */

interface Health {
  failures: number;
  cooldownUntil: number;
  /** Set while the cooldown is for a spent quota, which outlasts an ordinary failure. */
  quotaUntil?: number;
  lastOkMs?: number;
}

const BASE_COOLDOWN_MS = 20_000;
const MAX_COOLDOWN_MS = 5 * 60_000;
const state = new Map<string, Health>();

const get = (id: string): Health => {
  let h = state.get(id);
  if (!h) {
    h = { failures: 0, cooldownUntil: 0 };
    state.set(id, h);
  }
  return h;
};

/** Healthy models in their configured order, then cooling ones, soonest-available first. */
export function orderByHealth(ids: string[], now = Date.now()): string[] {
  const ready = ids.filter((id) => get(id).cooldownUntil <= now);
  const cooling = ids.filter((id) => get(id).cooldownUntil > now).sort((a, b) => get(a).cooldownUntil - get(b).cooldownUntil);
  return [...ready, ...cooling];
}

/**
 * A whole chain failing in one request (every model, each for an availability
 * reason) means the shared gateway is down, not one provider. Per-model
 * cooldowns cannot show that: the first model's 20 s cooldown has expired by
 * the time a slow third model gives up. So the chain is marked down for a
 * minute, doubling while it keeps failing (to five), and cleared by any answer.
 * While it is down a request tries one model, and the chat says the service is
 * down rather than "try again".
 */
const CHAIN_BASE_MS = 60_000;
const chains = new Map<string, { failures: number; downUntil: number }>();
const chainKey = (ids: string[]) => ids.join('|');

export function recordChainFailure(ids: string[], now = Date.now()) {
  const c = chains.get(chainKey(ids)) ?? { failures: 0, downUntil: 0 };
  c.failures += 1;
  c.downUntil = now + Math.min(MAX_COOLDOWN_MS, CHAIN_BASE_MS * 2 ** (c.failures - 1));
  chains.set(chainKey(ids), c);
}

export function recordChainSuccess(ids: string[]) {
  chains.delete(chainKey(ids));
}

/** The chain's outage state, to share with other server instances. */
export function chainState(ids: string[]): { failures: number; downUntil: number } | undefined {
  const c = chains.get(chainKey(ids));
  return c ? { ...c } : undefined;
}

/** Take on an outage another instance saw, if it runs later than what this one knows. */
export function adoptChainState(ids: string[], s: { failures: number; downUntil: number }) {
  const c = chains.get(chainKey(ids));
  if (!c || s.downUntil > c.downUntil) chains.set(chainKey(ids), { failures: s.failures, downUntil: s.downUntil });
}

/** A provider that refuses a key (401, 403) refuses it every time: the key is left out for an hour, not asked on every request. */
const REJECTED_MS = 60 * 60_000;
const rejected = new Map<string, number>();
export const recordRejected = (id: string, now = Date.now()) => void rejected.set(id, now + REJECTED_MS);
export const isRejected = (id: string, now = Date.now()) => (rejected.get(id) ?? 0) > now;

export const isCooling = (id: string, now = Date.now()) => (state.get(id)?.cooldownUntil ?? 0) > now;

export interface Cooldown {
  id: string;
  failures: number;
  until: number;
  quota: boolean;
}

/** The models that are sitting out, to share with other server instances. */
export function cooldowns(ids: string[], now = Date.now()): Cooldown[] {
  return ids.filter((id) => isCooling(id, now)).map((id) => {
    const h = get(id);
    return { id, failures: h.failures, until: h.cooldownUntil, quota: (h.quotaUntil ?? 0) > now };
  });
}

/** Take on a cooldown another instance saw. One that has run out still says how often the model had failed. */
export function adoptCooldown(c: Cooldown) {
  const h = get(c.id);
  if (c.until <= h.cooldownUntil) return;
  h.failures = Math.max(h.failures, c.failures);
  h.cooldownUntil = c.until;
  if (c.quota) h.quotaUntil = c.until;
}

export function chainDown(ids: string[], now = Date.now()): boolean {
  return (chains.get(chainKey(ids))?.downUntil ?? 0) > now;
}

export function recordSuccess(id: string, firstContentMs: number) {
  const h = get(id);
  h.failures = 0;
  h.cooldownUntil = 0;
  h.quotaUntil = 0;
  h.lastOkMs = firstContentMs;
}

export function recordFailure(id: string, opts: { retryAfterMs?: number; quota?: boolean } = {}, now = Date.now()) {
  const h = get(id);
  if (opts.quota) {
    if ((h.quotaUntil ?? 0) > now) return;
    // A cooldown already running for slowness is the same failure, seen earlier: it is not counted twice.
    if (h.cooldownUntil <= now) h.failures += 1;
    h.failures = Math.max(1, h.failures);
    h.quotaUntil = now + Math.min(MAX_QUOTA_COOLDOWN_MS, QUOTA_COOLDOWN_MS * 2 ** (h.failures - 1));
    h.cooldownUntil = Math.max(h.cooldownUntil, h.quotaUntil);
    return;
  }
  // Concurrent requests hitting the same outage count once, so a short blip
  // does not escalate straight to the maximum cooldown.
  if (h.cooldownUntil > now) return;
  h.failures += 1;
  const backoff = Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * 2 ** (h.failures - 1));
  h.cooldownUntil = now + Math.max(backoff, Math.min(opts.retryAfterMs ?? 0, MAX_COOLDOWN_MS));
}

/**
 * Whether an error says something about the model's availability (rate limit,
 * outage, timeout, network) rather than about this one request (bad input,
 * context too long, content filter). Only the former should cool a model for
 * every visitor.
 */
export function isTransient(err: unknown): boolean {
  const s = (err as { statusCode?: number } | null)?.statusCode;
  return s == null || s === 408 || s === 409 || s === 425 || s === 429 || s >= 500;
}

/**
 * A spent quota (HTTP 429, or the gateway's "quota exhausted" message) lasts
 * minutes, not seconds; each retry costs a visitor about 12 s before the next
 * model starts, so such a model sits out for five minutes, then ten, twenty and thirty while it stays spent:
 * a daily quota does not come back in five.
 */
export const QUOTA_COOLDOWN_MS = MAX_COOLDOWN_MS;
export const MAX_QUOTA_COOLDOWN_MS = 30 * 60_000;
export function isQuota(err: unknown): boolean {
  const e = err as { statusCode?: number; message?: string } | null;
  return e?.statusCode === 429 || /quota|exhausted|rate.?limit|too many requests/i.test(String(e?.message ?? err ?? ''));
}

/** Retry-After from an AI SDK APICallError, if present. */
export function retryAfterMs(err: unknown): number | undefined {
  const headers = (err as { responseHeaders?: Record<string, string> } | null)?.responseHeaders;
  const raw = headers?.['retry-after'] ?? headers?.['Retry-After'];
  if (!raw) return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

export function healthSnapshot(now = Date.now()) {
  return [...state.entries()].map(([id, h]) => ({ id, failures: h.failures, coolingForMs: Math.max(0, h.cooldownUntil - now), lastOkMs: h.lastOkMs }));
}

/** Test helper. */
export function resetHealth() {
  rejected.clear();
  state.clear();
  chains.clear();
}
