/**
 * FreeRouter exposes /audio/transcriptions but, as of 2026-12-10, no
 * transcription model behind it. Gemini Flash-Lite on its chat endpoint does
 * transcribe audio sent as a data URL (measured: 6 of 6 music phrases right,
 * 6–13 s), so that is the server path. It is slow, which is why the browser's
 * own recognition is preferred and this route is only the fallback.
 */
export const DEFAULT_STT_MODELS = ['google/gemini-3.5-flash-lite'];
const TIMEOUT_MS = 25_000;

const PROMPT =
  'You transcribe speech for a guitar theory app. Write exactly what was said, as plain text with no quotes or commentary. ' +
  'Use music spelling: B♭ not "B flat", F#m7b5, Csus4, ii–V–I, Mixolydian. If there is no speech, reply with nothing.';

export function freeRouterConfig(): { url: string; key: string } | null {
  const url = process.env.FREE_ROUTER_API_URL;
  const key = process.env.FREE_ROUTER_API_KEY;
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

export function sttModels(): string[] {
  const configured = process.env.VOICE_STT_MODELS?.split(',').map((s) => s.trim()).filter(Boolean);
  return configured?.length ? configured : DEFAULT_STT_MODELS;
}

/** Cleans a model's transcript: no wrapping quotes, no "Transcript:" label, no empty-speech filler. */
export function cleanTranscript(raw: string): string {
  let t = raw.trim().replace(/^(transcript(ion)?|text)\s*:\s*/i, '').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (/^\(?(no speech|silence|inaudible|empty)\)?\.?$/i.test(t)) t = '';
  return t.slice(0, 500);
}

export async function transcribe(
  wavBase64: string,
  opts: { lang?: string; signal?: AbortSignal } = {},
): Promise<{ ok: true; text: string; model: string } | { ok: false; model?: string; error: string }> {
  const cfg = freeRouterConfig();
  if (!cfg) return { ok: false, error: 'not configured' };
  let lastError = 'no model';
  for (const model of sttModels()) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    const onAbort = () => ctl.abort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(`${cfg.url}/chat/completions`, {
        method: 'POST',
        signal: ctl.signal,
        headers: { authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: 200,
          messages: [
            { role: 'system', content: PROMPT + (opts.lang ? ` The speaker's language is probably ${opts.lang}.` : '') },
            { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:audio/wav;base64,${wavBase64}` } }] },
          ],
        }),
      });
      const data = (await res.json().catch(() => null)) as { choices?: { message?: { content?: string | null } }[]; error?: { message?: string } } | null;
      const content = data?.choices?.[0]?.message?.content;
      if (res.ok && typeof content === 'string') return { ok: true, text: cleanTranscript(content), model };
      lastError = data?.error?.message?.slice(0, 120) ?? `HTTP ${res.status}`;
    } catch (e) {
      lastError = e instanceof Error ? e.name : 'error';
      if (opts.signal?.aborted) break;
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }
  return { ok: false, error: lastError };
}
