import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from '@ai-sdk/provider';

/**
 * FreeRouter is an OpenAI-compatible gateway. Free-tier upstreams come and go
 * (429 quota, 503 no upstream), so the coach runs on an ordered chain of
 * models and moves to the next one when a model fails before it has produced
 * any content. Once content has streamed to the user we never switch models
 * mid-answer.
 */

export const DEFAULT_COACH_MODELS = [
  // Ordered by live eval (tests/live) and measured latency through FreeRouter:
  // gemini-3.1-flash-lite and fr-fast answer in ~5 s; fr-quality passes every
  // task but takes 40 s or more, so it is the last resort.
  'google/gemini-3.1-flash-lite',
  'fr-fast',
  'fr-quality',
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

const CONTENT_PARTS = new Set<LanguageModelV4StreamPart['type']>([
  'text-delta',
  'reasoning-delta',
  'tool-input-start',
  'finish',
]);

export function fallbackModel(
  modelIds: string[],
  opts: { firstContentMs?: number } & FallbackEvents = {},
): LanguageModelV4 {
  const provider = freeRouter();
  const models = modelIds.map((id) => provider.chatModel(id));
  const firstContentMs = opts.firstContentMs ?? 15_000;

  return {
    specificationVersion: 'v4',
    provider: 'freerouter',
    modelId: modelIds.join('|'),
    supportedUrls: {},

    async doGenerate(options: LanguageModelV4CallOptions) {
      let lastError: unknown;
      for (const m of models) {
        if (options.abortSignal?.aborted) throw options.abortSignal.reason;
        try {
          const result = await m.doGenerate(options);
          opts.onModelSelected?.(m.modelId);
          return result;
        } catch (err) {
          lastError = err;
          opts.onAttemptFailed?.(m.modelId, describe(err));
        }
      }
      throw lastError ?? new Error('No coach model available');
    },

    async doStream(options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
      let lastError: unknown;
      for (const m of models) {
        if (options.abortSignal?.aborted) throw options.abortSignal.reason;
        const attempt = new AbortController();
        const onOuterAbort = () => attempt.abort(options.abortSignal?.reason);
        options.abortSignal?.addEventListener('abort', onOuterAbort, { once: true });
        try {
          const result = await withTimeout(
            m.doStream({ ...options, abortSignal: attempt.signal }),
            firstContentMs,
            attempt,
          );
          const reader = result.stream.getReader();
          const buffered: LanguageModelV4StreamPart[] = [];
          // Read until the model produces real content or fails.
          for (;;) {
            const next = await withTimeout(reader.read(), firstContentMs, attempt);
            if (next.done) throw new Error('stream ended without content');
            const part = next.value;
            if (part.type === 'error') throw part.error;
            if (part.type === 'response-metadata') {
              buffered.push({ ...part, modelId: m.modelId });
              continue;
            }
            buffered.push(part);
            if (CONTENT_PARTS.has(part.type)) break;
          }
          opts.onModelSelected?.(m.modelId);
          const stream = new ReadableStream<LanguageModelV4StreamPart>({
            start(controller) {
              for (const p of buffered) controller.enqueue(p);
            },
            async pull(controller) {
              const { done, value } = await reader.read();
              if (done) controller.close();
              else controller.enqueue(value);
            },
            cancel(reason) {
              attempt.abort(reason);
              return reader.cancel(reason);
            },
          });
          return { ...result, stream };
        } catch (err) {
          options.abortSignal?.removeEventListener('abort', onOuterAbort);
          if (options.abortSignal?.aborted) throw err;
          attempt.abort();
          lastError = err;
          opts.onAttemptFailed?.(m.modelId, describe(err));
        }
      }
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
