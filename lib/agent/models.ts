import { recoverTextToolCalls } from './textcalls';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';
import { chainDown, isQuota, isTransient, orderByHealth, QUOTA_COOLDOWN_MS, recordChainFailure, recordChainSuccess, recordFailure, recordSuccess, retryAfterMs } from './health';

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
  if (unavailable(err)) recordFailure(modelId, { retryAfterMs: Math.max(retryAfterMs(err) ?? 0, isQuota(err) ? QUOTA_COOLDOWN_MS : 0) });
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

export function fallbackModel(
  modelIds: string[],
  opts: { firstContentMs?: number; contentMs?: number; resolve?: (id: string) => LanguageModelV4 } & FallbackEvents = {},
): LanguageModelV4 {
  const resolve = opts.resolve ?? ((p) => (id: string) => p.chatModel(id))(freeRouter());
  const byId = new Map(modelIds.map((id) => [id, resolve(id)]));
  // Recomputed for every call (every agent step), so a model that just failed
  // for another visitor is skipped rather than costing this one a timeout.
  // While the whole chain is down, probe only the first configured model: it is the one wanted back
  // first, and it was picked for failing fast; a cooled-down slow model could hold the visitor 45 s.
  const ordered = () => (chainDown(modelIds) ? [byId.get(modelIds[0])!] : orderByHealth(modelIds).map((id) => byId.get(id)!));
  // Two deadlines. The connection must open quickly (a dead upstream fails here, fast).
  // The first content may take longer: some upstreams send a tool call only once it is
  // complete, and a practice plan or session is ~1,000 tokens, about 25 s at their speed.
  const firstContentMs = opts.firstContentMs ?? 15_000;
  const contentMs = opts.contentMs ?? Math.max(firstContentMs, 45_000);

  return {
    specificationVersion: 'v4',
    provider: 'freerouter',
    modelId: modelIds.join('|'),
    supportedUrls: {},

    async doGenerate(options: LanguageModelV4CallOptions) {
      let lastError: unknown;
      let allTransient = true;
      for (const m of ordered()) {
        if (options.abortSignal?.aborted) throw options.abortSignal.reason;
        const t0 = Date.now();
        try {
          const result = await m.doGenerate(options);
          if (!result.content.length) throw new EmptyResponseError();
          recordSuccess(m.modelId, Date.now() - t0);
          recordChainSuccess(modelIds);
          opts.onModelSelected?.(m.modelId);
          return result;
        } catch (err) {
          if (options.abortSignal?.aborted) throw err;
          lastError = err;
          allTransient &&= unavailable(err);
          noteFailure(m.modelId, err);
          opts.onAttemptFailed?.(m.modelId, describe(err));
        }
      }
      if (lastError && allTransient) recordChainFailure(modelIds);
      throw lastError ?? new Error('No coach model available');
    },

    async doStream(options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
      let lastError: unknown;
      const queue = ordered();
      let retriedEmpty = false;
      let allTransient = true;
      for (let i = 0; i < queue.length; i++) {
        const m = queue[i];
        if (options.abortSignal?.aborted) throw options.abortSignal.reason;
        const t0 = Date.now();
        const attempt = new AbortController();
        const onOuterAbort = () => attempt.abort(options.abortSignal?.reason);
        options.abortSignal?.addEventListener('abort', onOuterAbort, { once: true });
        const detach = () => options.abortSignal?.removeEventListener('abort', onOuterAbort);
        try {
          const result = await withTimeout(
            m.doStream({ ...options, abortSignal: attempt.signal }),
            firstContentMs,
            attempt,
          );
          const reader = result.stream.getReader();
          const buffered: LanguageModelV4StreamPart[] = [];
          // Read until the model produces real content or fails, within one overall deadline.
          const deadline = Date.now() + contentMs;
          for (;;) {
            const next = await withTimeout(reader.read(), Math.max(1, deadline - Date.now()), attempt);
            if (next.done) throw new EmptyResponseError();
            const part = next.value;
            if (part.type === 'error') throw part.error;
            if (part.type === 'finish') throw new EmptyResponseError();
            if (part.type === 'response-metadata') {
              buffered.push({ ...part, modelId: m.modelId });
              continue;
            }
            buffered.push(part);
            // Some upstreams open with an empty or whitespace text delta and then stop;
            // that is not an answer, so it must not commit the model.
            if (part.type === 'text-delta' && !part.delta.trim()) continue;
            if (CONTENT_PARTS.has(part.type)) break;
          }
          recordSuccess(m.modelId, Date.now() - t0);
          recordChainSuccess(modelIds);
          opts.onModelSelected?.(m.modelId);
          const stream = new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              for (const p of buffered) controller.enqueue(p);
            },
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  detach();
                  controller.close();
                  return;
                }
                // A model that fails after it has started is still unhealthy.
                if (value.type === 'error' && isTransient(value.error)) recordFailure(m.modelId, { retryAfterMs: retryAfterMs(value.error) });
                controller.enqueue(value);
              } catch (err) {
                detach();
                if (!options.abortSignal?.aborted && isTransient(err)) recordFailure(m.modelId, { retryAfterMs: retryAfterMs(err) });
                controller.error(err);
              }
            },
            cancel(reason) {
              detach();
              attempt.abort(reason);
              return reader.cancel(reason);
            },
          });
          // A tool call some upstreams write into the text is turned back into a real one.
          const names = new Set((options.tools ?? []).flatMap((t) => (t.type === 'function' ? [t.name] : [])));
          const recovered = names.size ? stream.pipeThrough(recoverTextToolCalls(names)) : stream;
          return { ...result, stream: options.toolChoice?.type === 'none' ? recovered.pipeThrough(dropToolCalls()) : recovered };
        } catch (err) {
          detach();
          if (options.abortSignal?.aborted) throw err;
          attempt.abort();
          lastError = err;
          allTransient &&= unavailable(err);
          noteFailure(m.modelId, err);
          opts.onAttemptFailed?.(m.modelId, describe(err));
          // An empty reply from the last model left is usually a fluke: ask it once more.
          if (err instanceof EmptyResponseError && i === queue.length - 1 && !retriedEmpty) {
            retriedEmpty = true;
            i--;
          }
        }
      }
      if (lastError && allTransient) recordChainFailure(modelIds);
      throw lastError ?? new Error('No coach model available');
    },
  };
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
