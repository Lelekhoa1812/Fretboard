import { keysFor } from './direct';
import { fetchPage } from './fetchpage';
import { linkOnly } from '../songs/linkonly';

/**
 * Web search through the FreeRouter gateway (POST /v1/search: Exa, Tavily or
 * Firecrawl). Optional reading of the top result pages needs the key's extract
 * scope. Every failure comes back as a typed reason so the coach can say
 * plainly that it could not check, rather than guess silently.
 *
 * When the gateway cannot search, the same three services are asked directly if their keys are
 * set (EXA_API_KEY_1 to _9, TAVILY_API_KEY_1 to _9, FIRECRAWL_API_KEY_1 to _9), and pages are read by the app itself.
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

interface SearchOptions {
  numResults?: number;
  readResults?: number;
  readMaxChars?: number;
  includeDomains?: string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function webSearch(query: string, opts: SearchOptions = {}): Promise<SearchOutcome> {
  const found = await rawSearch(query, opts);
  // From a site that does not allow reading it, a result is a link and nothing more.
  return found.ok ? { ...found, hits: found.hits.map((h) => (linkOnly(h.url) ? { title: h.title, url: h.url } : h)) } : found;
}

async function rawSearch(query: string, opts: SearchOptions): Promise<SearchOutcome> {
  const ends = Date.now() + (opts.timeoutMs ?? 30_000);
  const spare = DIRECT_SEARCH.some((d) => keysFor(d.envPrefix).length > 0);
  // With somewhere else to ask, the gateway gets part of the time rather than all of it.
  const first = await gatewaySearch(query, spare ? { ...opts, timeoutMs: Math.max(4_000, Math.round((ends - Date.now()) * 0.6)) } : opts);
  if (first.ok || !spare) return first;
  return (await directSearch(query, { ...opts, timeoutMs: ends - Date.now() })) ?? first;
}

interface DirectSearch {
  id: string;
  envPrefix: string;
  url: string;
  auth: (key: string) => Record<string, string>;
  body: (q: string, n: number, domains?: string[]) => unknown;
  /** The rows of the reply, each with a title, a url and one snippet or several. */
  hits: (reply: any) => Array<{ title?: unknown; url?: unknown; highlights?: unknown; snippet?: unknown }> | undefined;
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });
const DIRECT_SEARCH: DirectSearch[] = [
  {
    id: 'exa',
    envPrefix: 'EXA_API_KEY',
    url: 'https://api.exa.ai/search',
    auth: (key) => ({ 'x-api-key': key }),
    body: (query, numResults, d) => ({ query, type: 'auto', numResults, contents: { highlights: true }, ...(d?.length ? { includeDomains: d } : {}) }),
    hits: (r) => r?.results,
  },
  {
    id: 'tavily',
    envPrefix: 'TAVILY_API_KEY',
    url: 'https://api.tavily.com/search',
    auth: bearer,
    body: (query, max_results, d) => ({ query, search_depth: 'basic', topic: 'general', max_results, ...(d?.length ? { include_domains: d } : {}) }),
    hits: (r) => r?.results?.map((x: any) => ({ title: x?.title, url: x?.url, snippet: x?.content })),
  },
  {
    id: 'firecrawl',
    envPrefix: 'FIRECRAWL_API_KEY',
    url: 'https://api.firecrawl.dev/v2/search',
    auth: bearer,
    body: (query, limit, d) => ({ query, limit: Math.min(10, limit), sources: ['web'], highlights: false, ...(d?.length ? { includeDomains: d } : {}) }),
    hits: (r) => r?.data?.web?.map((x: any) => ({ title: x?.title, url: x?.url, snippet: x?.description })),
  },
];

let searchTurn = 0;

/** The next keys to try, wrapping around so later slots share the load. At most two attempts. */
export function searchKeys(prefix: string, env: Record<string, string | undefined> = process.env, start = searchTurn++): string[] {
  const keys = keysFor(prefix, env);
  if (!keys.length) return [];
  return keys.map((_, i) => keys[(start + i) % keys.length]).slice(0, 2);
}

/** Asks each service that has a key, in order, until one answers. Null when none did. */
async function directSearch(query: string, opts: SearchOptions): Promise<SearchOutcome | null> {
  const f = opts.fetchImpl ?? fetch;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  for (const d of DIRECT_SEARCH) {
    for (const key of searchKeys(d.envPrefix)) {
      const left = deadline - Date.now();
      if (left < 1_000) return null;
      try {
        const res = await f(d.url, {
          method: 'POST',
          headers: { ...d.auth(key), 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(d.body(query.slice(0, 400), opts.numResults ?? 5, opts.includeDomains)),
          signal: AbortSignal.timeout(left),
        });
        const rows = res.ok ? d.hits(await res.json()) : undefined;
        if (!Array.isArray(rows)) continue;
        const hits = rows
          .filter((r) => typeof r?.url === 'string' && /^https?:\/\//.test(r.url))
          .map((r) => ({
            title: String(r.title ?? '').slice(0, 500),
            url: String(r.url),
            highlights: (Array.isArray(r.highlights) ? r.highlights : [r.snippet]).filter((x): x is string => typeof x === 'string' && !!x).map((x) => x.slice(0, 2_000)),
          }));
        return { ok: true, model: `direct:${d.id}`, hits };
      } catch {
        /* this key or service did not answer: ask the next */
      }
    }
  }
  return null;
}

async function gatewaySearch(query: string, opts: SearchOptions = {}): Promise<SearchOutcome> {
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
        const again = await gatewaySearch(query, { ...opts, readResults: 0, timeoutMs: deadline - Date.now() });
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
 * Reader), each under its own deadline; one the gateway cannot read is fetched
 * directly in the time left. Pages that fail or arrive late are left out, so
 * one slow site never holds up the answer.
 */
export async function readPages(urls: string[], opts: { timeoutMs?: number; maxChars?: number; fetchImpl?: typeof fetch; fetchPageImpl?: typeof fetchPage } = {}): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const maxChars = opts.maxChars ?? 20_000;
  // A test that stands in for the network stands in for all of it.
  const own = opts.fetchPageImpl ?? (opts.fetchImpl ? null : fetchPage);
  await Promise.allSettled(
    urls.filter((url) => !linkOnly(url)).map(async (url) => {
      const deadline = Date.now() + (opts.timeoutMs ?? 20_000);
      let text = await gatewayRead(url, (deadline - Date.now()) * (own ? 0.65 : 1), opts.fetchImpl ?? fetch).catch(() => null);
      if (!text && own && deadline - Date.now() > 1_000) text = await own(url, { timeoutMs: deadline - Date.now(), maxChars });
      if (text) out.set(url, text.slice(0, maxChars));
    }),
  );
  return out;
}

async function gatewayRead(url: string, timeoutMs: number, f: typeof fetch): Promise<string | null> {
  const base = process.env.FREE_ROUTER_API_URL?.replace(/\/$/, '');
  const key = process.env.FREE_ROUTER_API_KEY;
  if (!base || !key) return null;
  const res = await f(`${base}/extract`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'jina/reader', url }),
    signal: AbortSignal.timeout(Math.round(timeoutMs)),
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { content?: string };
  return typeof body.content === 'string' && body.content.trim() ? body.content : null;
}

export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
