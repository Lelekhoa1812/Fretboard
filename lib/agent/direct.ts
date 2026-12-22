import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { isRejected } from './health';

/**
 * Providers the coach can reach without FreeRouter, for when FreeRouter itself is down. FreeRouter
 * always comes first; these are the same upstreams it uses, called directly with their own keys.
 * Keys are read from the same numbered variables FreeRouter exports (NVIDIA_NIM_API_KEY_1 to _9),
 * and a provider with no key is simply not in the list.
 *
 * Groq is left out on purpose: its free limit of 8,000 tokens a minute is less than one coach
 * request, so it could only ever fail.
 */
export interface DirectProvider {
  id: string;
  envPrefix: string;
  baseURL: string;
  models: string[];
}

export const DIRECT_PROVIDERS: DirectProvider[] = [
  // The model the coach's own live eval ranks first.
  { id: 'google', envPrefix: 'GEMINI_API_KEY', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', models: ['gemini-3.5-flash-lite'] },
  { id: 'nvidia', envPrefix: 'NVIDIA_NIM_API_KEY', baseURL: 'https://integrate.api.nvidia.com/v1', models: ['nvidia/nemotron-3-ultra-550b-a55b'] },
  { id: 'openrouter', envPrefix: 'OPEN_ROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1', models: ['nvidia/nemotron-3-ultra-550b-a55b:free'] },
  { id: 'mistral', envPrefix: 'MISTRAL_API_KEY', baseURL: 'https://api.mistral.ai/v1', models: ['ministral-14b-2512'] },
];

/** Keys for a prefix: PREFIX_1 to PREFIX_9, then PREFIX alone. Duplicates and blanks are dropped. */
export function keysFor(prefix: string, env: Record<string, string | undefined> = process.env): string[] {
  const all = [...Array.from({ length: 9 }, (_, i) => env[`${prefix}_${i + 1}`]), env[prefix]];
  return [...new Set(all.map((k) => k?.trim()).filter((k): k is string => !!k))];
}

export interface DirectModel {
  /** Shown in logs and metrics: names the key by its place in the list, never by its value. */
  id: string;
  resolve: () => LanguageModelV4;
}

/** At most this many keys of one provider are tried in one request: more would only spend its time. */
const KEYS_PER_PROVIDER = 2;
let turn = 0;

/** The direct models to try, in order. Each request starts at the next key, so the keys share the load. */
export function directModels(env: Record<string, string | undefined> = process.env): DirectModel[] {
  if (env.COACH_DIRECT === 'off') return [];
  const start = turn++;
  return DIRECT_PROVIDERS.flatMap((p) => {
    const keys = keysFor(p.envPrefix, env);
    const id = (model: string, slot: number) => `direct:${p.id}/${model}#${slot + 1}`;
    // A key the provider has refused gives its place to the next one that works.
    const slots = keys.map((_, i) => (start + i) % keys.length).filter((slot) => !p.models.every((m) => isRejected(id(m, slot))));
    return slots.slice(0, KEYS_PER_PROVIDER).flatMap((slot) =>
      p.models.map((model) => ({
        id: id(model, slot),
        resolve: () => createOpenAICompatible({ name: p.id, baseURL: p.baseURL, apiKey: keys[slot], includeUsage: true }).chatModel(model),
      })),
    );
  });
}
