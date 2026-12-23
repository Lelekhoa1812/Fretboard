import { directModels, type DirectModel } from './direct';
import { recoverTextToolCalls } from './textcalls';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import { chainDown, isCooling, isQuota, isTransient, orderByHealth, recordChainFailure, recordChainSuccess, recordFailure, recordRejected, recordSuccess, retryAfterMs } from './health';

/**
 * FreeRouter is an OpenAI-compatible gateway. Free-tier upstreams come and go
 * (429 quota, 503 no upstream), so the coach runs on an ordered chain of
 * models and moves to the next one when a model fails before it has produced
 * any content. Once content has streamed to the user we never switch models
 * mid-answer.
 */

export const DEFAULT_COACH_MODELS = [
  // Ordered by live eval (tests/live, 26 tasks) through FreeRouter, 2026-12-10:
  // gemini-3.5-flash-lite passed 24/26 at a median of 16 s; fr-fast was 43 s
  // and fr-quality slower still, so they are the fallbacks. (gemini-3.1-flash-lite
  // was withdrawn from the gateway; gemini-3.5-flash and 3.6-flash passed only
  // 6 and 4 of 26, mostly by skipping the tools.)
  // Head to head on 12 tasks, 2026-12-11: fr-fast passed 11/12 (median 23 s),
  // fr-quality 7/12 (median 25 s, three runs with no output at all), so fr-fast
  // stays ahead of fr-quality.
  // Bake-off of six gateway models on 14 tasks, 2026-12-11: fr-fast and
  // nemotron-3-ultra both passed 9/14 (fr-fast with no failed calls, median 34 s;
  // nemotron 24 s, three failed calls), so nemotron replaces fr-quality as the
  // third choice. gpt-oss-120b (Groq) and gemini-3.1-flash-lite failed every call.
  'google/gemini-3.5-flash-lite',
  'fr-fast',
  'nvidia/nvidia/nemotron-3-ultra-550b-a55b',
];

export function coachModelChain(): string[] {
  const configured = process.env.COACH_MODELS?.split(',').map((s) => s.trim()).filter(Boolean);
  return configured?.length ? configured : DEFAULT_COACH_MODELS;
}

export function freeRouter() {
  const baseURL = process.env.FREE_ROUTER_API_URL;
  const apiKey = process.env.FREE_ROUTER_API_KEY;
  if (!baseURL || !apiKey) throw new MissingConfigError();
  return createOpenAICompatible({ name: 'freerouter', baseURL: baseURL.replace(/\/$/, ''), apiKey, includeUsage: true });
}

export class MissingConfigError extends Error {
  constructor() {
    super('FREE_ROUTER_API_URL and FREE_ROUTER_API_KEY must be set');
    this.name = 'MissingConfigError';
  }
}

export interface FallbackEvents {
  onAttemptFailed?: (modelId: string, reason: string) => void;
  onModelSelected?: (modelId: string) => void;
}

// A model has committed once it produces something the user or the agent loop
// can use. A bare `finish` with nothing before it is an empty answer, which
// free upstreams sometimes return with HTTP 200; that moves to the next model.
const CONTENT_PARTS = new Set<LanguageModelV4StreamPart['type']>(['text-delta', 'reasoning-delta', 'tool-input-start', 'tool-call']);

class EmptyResponseError extends Error {
  constructor() {
    super('empty response');
    this.name = 'EmptyResponseError';
  }
}

/** An availability failure (outage, timeout, empty reply), not one about this request. */
const unavailable = (err: unknown) => err instanceof EmptyResponseError || isTransient(err);

function noteFailure(modelId: string, err: unknown) {
  const status = (err as { statusCode?: number } | null)?.statusCode;
  if (modelId.startsWith('direct:') && (status === 401 || status === 403)) return recordRejected(modelId);
  if (unavailable(err)) recordFailure(modelId, { retryAfterMs: retryAfterMs(err), quota: isQuota(err) });
}

/**
 * Under tool choice none, a model that calls a tool anyway ends the whole answer in an SDK error ("could not reach a model").
 * Its tool-call parts are dropped and the step ends as a plain stop, so the app can ask again for the words.
 */
export function dropToolCalls(): TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart> {
  let dropped = false;
  return new TransformStream({
    transform(part, controller) {
      if (part.type === 'tool-input-start' || part.type === 'tool-input-delta' || part.type === 'tool-input-end' || part.type === 'tool-call') {
        dropped = true;
        return;
      }
      if (part.type === 'finish' && dropped && part.finishReason.unified === 'tool-calls') {
        controller.enqueue({ ...part, finishReason: { ...part.finishReason, unified: 'stop' } });
        return;
      }
      controller.enqueue(part);
    },
  });
}

/** Once FreeRouter's models have used this long without an answer, a direct provider is asked instead. */
const GATEWAY_BUDGET_MS = 40_000;

/**
 * A model that has said nothing for this long is not waited for alone: the next healthy one is asked as well, and the
 * first to answer is used. A spent model can take 13 s to say so, and a stalled one 45 s; a healthy one starts in 2 to 6.
 */
const HEDGE_MS = 5_000;

/**
 * When FreeRouter has not started after this long, NVIDIA is asked directly as well, with our own key, and the first to
 * answer is used. FreeRouter is still asked first on every step: losing this race does not sit its model out.
 */
const DIRECT_HEDGE_MS = 10_000;
const RACER = 'direct:nvidia/';

export function fallbackModel(
  modelIds: string[],
  opts: { firstContentMs?: number; contentMs?: number; hedgeMs?: number; directHedgeMs?: number; gatewayBudgetMs?: number; resolve?: (id: string) => LanguageModelV4; direct?: DirectModel[] } & FallbackEvents = {},
): LanguageModelV4 {
  // Tests pass their own models; a real run adds whatever direct providers have a key.
  const direct = opts.direct ?? (opts.resolve ? [] : directModels());
  const gateway = opts.resolve ?? gatewayResolver(direct.length > 0);
  const viaGateway: Candidate[] = gateway ? modelIds.map((id) => ({ id, model: gateway(id), gateway: true })) : [];
  const viaDirect: Candidate[] = direct.map((d) => ({ id: d.id, model: d.resolve(), gateway: false }));
  const pick = (from: Candidate[]) => orderByHealth(from.map((c) => c.id)).map((id) => from.find((c) => c.id === id)!);
  // Recomputed for every call (every agent step), so a model that just failed
  // for another visitor is skipped rather than costing this one a timeout.
  // While the whole chain is down, probe only the first configured model: it is the one wanted back
  // first, and it was picked for failing fast; a cooled-down slow model could hold the visitor 45 s.
  // With direct providers to turn to, they answer first during that time, and FreeRouter is probed last.
  const ordered = (): Candidate[] => {
    if (!chainDown(modelIds)) return [...pick(viaGateway), ...pick(viaDirect)];
    return viaDirect.length ? [...pick(viaDirect), ...viaGateway.slice(0, 1)] : viaGateway.slice(0, 1);
  };
  // FreeRouter is down when each of its models failed for that reason, whoever answered in the end.
  const outage = () => {
    const failed = new Set<string>();
    let allTransient = true;
    return {
      note(c: Candidate, err: unknown) {
        if (!c.gateway) return;
        failed.add(c.id);
        allTransient &&= unavailable(err);
        if (allTransient && (failed.size === viaGateway.length || chainDown(modelIds))) recordChainFailure(modelIds);
      },
      /** FreeRouter has had its share of the time: leave the rest of it to a direct provider. */
      gaveUp(c: Candidate, t0: number) {
        if (!c.gateway || !viaDirect.length || !failed.size || Date.now() - t0 < (opts.gatewayBudgetMs ?? GATEWAY_BUDGET_MS)) return false;
        if (allTransient) recordChainFailure(modelIds);
        return true;
      },
    };
  };
  // Two deadlines. The connection must open quickly (a dead upstream fails here, fast).
  // The first content may take longer: some upstreams send a tool call only once it is
  // complete, and a practice plan or session is ~1,000 tokens, about 25 s at their speed.
  const firstContentMs = opts.firstContentMs ?? 15_000;
  const hedgeMs = opts.hedgeMs ?? HEDGE_MS;
  const directHedgeMs = opts.directHedgeMs ?? DIRECT_HEDGE_MS;
  const contentMs = opts.contentMs ?? Math.max(firstContentMs, 45_000);

  return {
    specificationVersion: 'v4',
    provider: 'freerouter',
    modelId: modelIds.join('|'),
    supportedUrls: {},

    async doGenerate(options: LanguageModelV4CallOptions) {
      let lastError: unknown;
      const down = outage();
      for (const c of ordered()) {
        const m = c.model;
        if (options.abortSignal?.aborted) throw options.abortSignal.reason;
        const t0 = Date.now();
        try {
          const result = await m.doGenerate(options);
          if (!result.content.length) throw new EmptyResponseError();
          recordSuccess(c.id, Date.now() - t0);
          if (c.gateway) recordChainSuccess(modelIds);
          opts.onModelSelected?.(c.id);
          return result;
        } catch (err) {
          if (options.abortSignal?.aborted) throw err;
          lastError = err;
          down.note(c, err);
          noteFailure(c.id, err);
          opts.onAttemptFailed?.(c.id, describe(err));
        }
      }
      throw lastError ?? new Error('No coach model available');
    },

    async doStream(options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
      let lastError: unknown;
      const queue = ordered();
      let retriedEmpty = false;
      const began = Date.now();
      const down = outage();
      let skipGateway = false;
      let next = 0;
      type Outcome = { c: Candidate; run: Attempt; ok?: Awaited<ReturnType<typeof open>>; err?: unknown };
      const live = new Map<Attempt, Promise<Outcome>>();

      const used = new Set<Candidate>();
      let lastStart = began;
      let order = 0;
      const start = (c: Candidate) => {
        const run = new Attempt(options.abortSignal);
        used.add(c);
        lastStart = Date.now();
        run.gateway = c.gateway;
        run.order = order++;
        live.set(run, open(c, run, options).then((ok) => ({ c, run, ok }), (err: unknown) => ({ c, run, err })));
      };
      const startNext = () => {
        while (next < queue.length) {
          const c = queue[next++];
          if (used.has(c)) continue;
          skipGateway ||= down.gaveUp(c, began);
          if (skipGateway && c.gateway) continue;
          start(c);
          return true;
        }
        return false;
      };
      const failed = ({ c, err }: Outcome) => {
        noteFailure(c.id, err);
        opts.onAttemptFailed?.(c.id, describe(err));
      };

      startNext();
      while (live.size) {
        // A healthy model of the same kind is asked early; while only FreeRouter is being waited on, NVIDIA may join too.
        const waiting = [...live.values()];
        const running = [...live.keys()];
        const after = queue[next];
        const peer = running.length === 1 && !!after && !used.has(after) && after.gateway === running[0]!.gateway && !isCooling(after.id) ? after : undefined;
        const racer = running.every((r) => r.gateway) ? queue.find((q) => q.id.startsWith(RACER) && !used.has(q) && !isCooling(q.id)) : undefined;
        const peerIn = peer ? lastStart + hedgeMs - Date.now() : Infinity;
        const racerIn = racer ? began + directHedgeMs - Date.now() : Infinity;
        const wait = Math.min(peerIn, racerIn);
        const first = await firstOf(waiting, wait === Infinity ? null : Math.max(0, wait));
        if (!first) {
          if (racer && racerIn <= peerIn) start(racer);
          else startNext();
          continue;
        }
        const { c, run, ok, err } = first;
        live.delete(run);
        if (options.abortSignal?.aborted) {
          for (const other of live.keys()) other.stop(options.abortSignal.reason);
          run.stop(options.abortSignal.reason);
          throw err ?? options.abortSignal.reason;
        }
        if (ok) {
          recordSuccess(c.id, run.firstContentMs);
          if (c.gateway) recordChainSuccess(modelIds);
          opts.onModelSelected?.(c.id);
          // A model overtaken by one of its own kind sits out the next steps. It is still listened to, so a spent quota is learned as one.
          for (const [other, outcome] of live) {
            if (other.order < run.order && other.gateway === run.gateway) recordFailure(other.id);
            void outcome.then((o) => {
              if (o.err && !options.abortSignal?.aborted) failed(o);
              other.stop(new Error('another model answered first'));
            });
          }
          return ok;
        }
        run.stop();
        lastError = err;
        down.note(c, err);
        failed(first);
        if (live.size || startNext()) continue;
        // An empty reply from the last model left is usually a fluke: ask it once more.
        if (err instanceof EmptyResponseError && !retriedEmpty) {
          retriedEmpty = true;
          start(c);
        }
      }
      throw lastError ?? new Error('No coach model available');
    },
  };

  /** Asks one model and resolves once it has produced real content, with its stream from the start. */
  async function open(c: Candidate, run: Attempt, options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
    run.id = c.id;
    const t0 = Date.now();
    const result = await withTimeout(c.model.doStream({ ...options, abortSignal: run.signal }), firstContentMs, run.controller);
    const reader = result.stream.getReader();
    const buffered: LanguageModelV4StreamPart[] = [];
    // Read until the model produces real content or fails, within one overall deadline.
    const deadline = Date.now() + contentMs;
    for (;;) {
      const next = await withTimeout(reader.read(), Math.max(1, deadline - Date.now()), run.controller);
      if (next.done) throw new EmptyResponseError();
      const part = next.value;
      if (part.type === 'error') throw part.error;
      if (part.type === 'finish') throw new EmptyResponseError();
      if (part.type === 'response-metadata') {
        buffered.push({ ...part, modelId: c.id });
        continue;
      }
      buffered.push(part);
      // Some upstreams open with an empty or whitespace text delta and then stop;
      // that is not an answer, so it must not commit the model.
      if (part.type === 'text-delta' && !part.delta.trim()) continue;
      if (CONTENT_PARTS.has(part.type)) break;
    }
    run.firstContentMs = Date.now() - t0;
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      start(controller) {
        for (const p of buffered) controller.enqueue(p);
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            run.detach();
            controller.close();
            return;
          }
          // A model that fails after it has started is still unhealthy.
          if (value.type === 'error' && isTransient(value.error)) recordFailure(c.id, { retryAfterMs: retryAfterMs(value.error) });
          controller.enqueue(value);
        } catch (err) {
          run.detach();
          if (!options.abortSignal?.aborted && isTransient(err)) recordFailure(c.id, { retryAfterMs: retryAfterMs(err) });
          controller.error(err);
        }
      },
      cancel(reason) {
        run.stop(reason);
        return reader.cancel(reason);
      },
    });
    // A tool call some upstreams write into the text is turned back into a real one.
    const names = new Set((options.tools ?? []).flatMap((t) => (t.type === 'function' ? [t.name] : [])));
    const recovered = names.size ? stream.pipeThrough(recoverTextToolCalls(names)) : stream;
    return { ...result, stream: options.toolChoice?.type === 'none' ? recovered.pipeThrough(dropToolCalls()) : recovered };
  }
}

/** One request to one model, which can be stopped without stopping the others. */
class Attempt {
  id = '';
  gateway = false;
  order = 0;
  firstContentMs = 0;
  readonly controller = new AbortController();
  private readonly onOuter: () => void;
  constructor(private readonly outer?: AbortSignal) {
    this.onOuter = () => this.controller.abort(outer?.reason);
    if (outer?.aborted) this.onOuter();
    else outer?.addEventListener('abort', this.onOuter, { once: true });
  }
  get signal() {
    return this.controller.signal;
  }
  detach() {
    this.outer?.removeEventListener('abort', this.onOuter);
  }
  stop(reason?: unknown) {
    this.detach();
    this.controller.abort(reason);
  }
}

/** The first of these to settle, or null when `ms` passes first. */
function firstOf<T>(all: Promise<T>[], ms: number | null): Promise<T | null> {
  if (ms === null) return Promise.race(all);
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([...all, new Promise<null>((r) => (t = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(t));
}

interface Candidate {
  id: string;
  model: LanguageModelV4;
  /** Reached through FreeRouter, rather than the provider itself. */
  gateway: boolean;
}

/** FreeRouter's models, or none when it is not set up and direct providers can answer without it. */
function gatewayResolver(optional: boolean): ((id: string) => LanguageModelV4) | null {
  try {
    const p = freeRouter();
    return (id) => p.chatModel(id);
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

function withTimeout<T>(p: PromiseLike<T>, ms: number, controller: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      const err = new Error(`no response within ${ms} ms`);
      controller.abort(err);
      reject(err);
    }, ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export function describe(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { statusCode?: number; message?: string };
    return `${e.statusCode ? `HTTP ${e.statusCode}: ` : ''}${(e.message ?? String(err)).slice(0, 160)}`;
  }
  return String(err).slice(0, 160);
}
