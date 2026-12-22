import type { JSONSchema7 } from '@ai-sdk/provider';

/**
 * A model that sends one value where a tool takes a list ("symbols": "C") means a list of one. Refusing it costs
 * the learner a whole extra round; every other mistake still goes back to the model. Null when nothing was changed.
 */
export function wrapLists(input: string, schema: JSONSchema7): string | null {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  let changed = false;
  for (const [key, prop] of Object.entries((schema.properties ?? {}) as Record<string, { type?: unknown } | boolean | null>)) {
    const v = out[key];
    if (!prop || typeof prop !== 'object' || prop.type !== 'array' || v === undefined || v === null || Array.isArray(v)) continue;
    out[key] = [v];
    changed = true;
  }
  return changed ? JSON.stringify(out) : null;
}
