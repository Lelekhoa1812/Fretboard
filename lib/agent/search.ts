/**
 * Web search through the FreeRouter gateway (POST /v1/search: Exa, Tavily or
 * Firecrawl). Optional reading of the top result pages needs the key's extract
 * scope. Every failure comes back as a typed reason so the coach can say
 * plainly that it could not check, rather than guess silently.
 */

export interface SearchHit {
  title: string;
  url: string;
  highlights?: string[];
  text?: string;
  page?: string;
}
export type SearchOutcome = { ok: true; hits: SearchHit[]; model: string } | { ok: false; reason: 'not_configured' | 'not_allowed' | 'failed' | 'timeout'; detail: string };

const MODELS = ['exa/search', 'tavily/search', 'firecrawl/search'];

export async function webSearch(
  query: string,
  opts: { numResults?: number; readResults?: number; readMaxChars?: number; includeDomains?: string[]; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<SearchOutcome> {
  const base = process.env.FREE_ROUTER_API_URL?.replace(/\/$/, '');
  const key = process.env.FREE_ROUTER_API_KEY;
  if (!base || !key) return { ok: false, reason: 'not_configured', detail: 'Web search is not configured.' };
  const f = opts.fetchImpl ?? fetch;
  const deadline = Date.now() + (opts.timeoutMs ?? 30_000);
  let last: SearchOutcome = { ok: false, reason: 'failed', detail: 'No search model answered.' };
  let read = opts.readResults ?? 0;
  for (const model of MODELS) {
    const left = deadline - Date.now();
    if (left < 2_000) return { ok: false, reason: 'timeout', detail: 'Web search took too long.' };
    try {
      const res = await f(`${base}/search`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          query: query.slice(0, 400),
          num_results: opts.numResults ?? 5,
          ...(read ? { read_results: read, read_max_chars: opts.readMaxChars ?? 12_000 } : {}),
          ...(opts.includeDomains?.length ? { include_domains: opts.includeDomains } : {}),
        }),
        signal: AbortSignal.timeout(left),
      });
      type RawHit = Omit<SearchHit, 'page'> & { page?: string | { content?: string } | null };
      const body = (await res.json().catch(() => ({}))) as { data?: RawHit[]; error?: { code?: string; message?: string; param?: string } };
      if (res.ok && Array.isArray(body.data)) {
        // The gateway returns a read page as { content, final_url, title, ... }; older versions sent the text itself.
        const pageText = (p: RawHit['page']) => (typeof p === 'string' ? p : typeof p?.content === 'string' ? p.content : undefined);
        return { ok: true, model, hits: body.data.map((d) => ({ title: String(d.title ?? ''), url: String(d.url ?? ''), highlights: d.highlights, text: d.text, page: pageText(d.page) })) };
      }
      const code = body.error?.code ?? `http_${res.status}`;
      // Reading pages needs the extract scope: fall back to a plain search on the same model.
      if (code === 'insufficient_scope' && body.error?.param === 'read_results' && read) {
        read = 0;
        const again = await webSearch(query, { ...opts, readResults: 0, timeoutMs: deadline - Date.now() });
        return again;
      }
      if (res.status === 401 || code === 'insufficient_scope') return { ok: false, reason: 'not_allowed', detail: 'The app’s gateway key is not allowed to search the web.' };
      last = { ok: false, reason: 'failed', detail: `${model}: ${code}` };
      // 404 model_not_found or a provider outage: try the next search model.
    } catch (err) {
      last = { ok: false, reason: (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'failed', detail: `${model}: ${(err as Error)?.message ?? err}` };
    }
  }
  return last;
}

/**
 * Reads several public pages at once through the gateway's /v1/extract (Jina
 * Reader), each under its own deadline. Pages that fail or arrive late are
 * left out, so one slow site never holds up the answer.
 */
export async function readPages(urls: string[], opts: { timeoutMs?: number; maxChars?: number; fetchImpl?: typeof fetch } = {}): Promise<Map<string, string>> {
  const base = process.env.FREE_ROUTER_API_URL?.replace(/\/$/, '');
  const key = process.env.FREE_ROUTER_API_KEY;
  const out = new Map<string, string>();
  if (!base || !key || !urls.length) return out;
  const f = opts.fetchImpl ?? fetch;
  await Promise.allSettled(
    urls.map(async (url) => {
      const res = await f(`${base}/extract`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'jina/reader', url }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
      });
      if (!res.ok) return;
      const body = (await res.json().catch(() => ({}))) as { content?: string };
      if (typeof body.content === 'string' && body.content.trim()) out.set(url, body.content.slice(0, opts.maxChars ?? 20_000));
    }),
  );
  return out;
}

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
