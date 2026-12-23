import { lookup as dnsLookup } from 'node:dns/promises';
import { linkOnly } from '../songs/linkonly';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

/**
 * Reads one public web page itself, for when the gateway's reader is away. The address may come
 * from a search result or a visitor, so the server must never be talked into fetching something
 * private: only http and https on their usual ports, no credentials in the address, every address
 * the name resolves to must be public, the connection goes to the address that was checked (so a
 * second DNS answer cannot redirect it), and each redirect is checked again from the start.
 *
 * robots.txt is not consulted (the owner's decision, 22 Dec 2026): a page is read once, for the
 * person who asked about it, with an honest user agent and one request at a time per site.
 */
const USER_AGENT = 'FretboardCoach/1.0 (reads a page a player asked about)';
const MAX_REDIRECTS = 4;
const MAX_BYTES = 2_000_000;
const SAME_SITE_GAP_MS = 1_000;

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, bits, 'ipv4');
// Only 2000::/3 is public IPv6; inside it, the ranges that carry or stand for another address are refused too.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) blocked.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !blocked.check(ip, 'ipv4');
  // Mapped (::ffff:10.0.0.1) and NAT64 (64:ff9b::) forms fall outside 2000::/3, so they are refused here.
  if (kind === 6) return globalV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6');
  return false;
}

const PRIVATE_NAME = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|test|example|invalid|onion|arpa)$/i;

/** The address to fetch, or null when it is not a plain public web address. */
export function publicUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.port && u.port !== '80' && u.port !== '443') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host)) return isPublicAddress(host) ? u : null;
  if (!host.includes('.') || PRIVATE_NAME.test(host)) return null;
  return u;
}

type Resolve = (host: string) => Promise<Array<{ address: string; family: number }>>;
const resolveAll: Resolve = (host) => dnsLookup(host, { all: true, verbatim: true });

/** One public address for the host, or an error when any of its addresses is private. */
export async function checkedAddress(host: string, resolve: Resolve = resolveAll) {
  const bare = host.replace(/^\[|\]$/g, '');
  const all = isIP(bare) ? [{ address: bare, family: isIP(bare) }] : await resolve(bare);
  if (!all.length || !all.every((a) => isPublicAddress(a.address))) throw new Error('This address is not on the public web.');
  return all.find((a) => a.family === 4) ?? all[0];
}

const lastAsked = new Map<string, number>();
/** Waits so that one site is asked at most once a second. */
async function takeTurn(host: string, deadline: number) {
  const now = Date.now();
  const at = Math.max(now, (lastAsked.get(host) ?? 0) + SAME_SITE_GAP_MS);
  if (at >= deadline) throw new Error('Out of time.');
  lastAsked.set(host, at);
  if (lastAsked.size > 500) lastAsked.delete(lastAsked.keys().next().value!);
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

function get(u: URL, at: { address: string; family: number }, deadline: number): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(
      u,
      {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain;q=0.9', 'Accept-Encoding': 'gzip, deflate, br' },
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
        agent: false,
        lookup: (_h, opts, cb) => {
          const done = cb as (e: null, a: unknown, f?: number) => void;
          if ((opts as { all?: boolean }).all) done(null, [at]);
          else done(null, at.address, at.family);
        },
      },
      resolve,
    );
    req.on('error', reject);
    req.end();
  });
}

async function readBody(res: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of res) {
    size += (chunk as Buffer).length;
    if (size > MAX_BYTES) {
      res.destroy();
      throw new Error('The page is too large.');
    }
    parts.push(chunk as Buffer);
  }
  const raw = Buffer.concat(parts);
  const limit = { maxOutputLength: MAX_BYTES * 2 };
  const enc = String(res.headers['content-encoding'] ?? '').toLowerCase();
  return enc === 'gzip' ? gunzipSync(raw, limit) : enc === 'br' ? brotliDecompressSync(raw, limit) : enc === 'deflate' ? inflateSync(raw, limit) : raw;
}

export async function fetchPage(raw: string, opts: { timeoutMs?: number; maxChars?: number } = {}): Promise<string | null> {
  const deadline = Date.now() + (opts.timeoutMs ?? 12_000);
  let next: string = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = publicUrl(next);
    // Checked at every hop, so no redirect leads to a site that does not allow reading it.
    if (!u || linkOnly(u.toString())) return null;
    const at = await checkedAddress(u.hostname);
    if (hop === 0) await takeTurn(u.hostname, deadline);
    const res = await get(u, at, deadline);
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.destroy();
      next = new URL(res.headers.location, u).toString();
      continue;
    }
    const type = String(res.headers['content-type'] ?? '');
    if (status !== 200 || !/^text\/(html|plain)|^application\/xhtml/i.test(type)) {
      res.destroy();
      return null;
    }
    const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8';
    const bytes = await readBody(res);
    let text: string;
    try {
      text = new TextDecoder(charset).decode(bytes);
    } catch {
      text = new TextDecoder().decode(bytes);
    }
    return (/^text\/plain/i.test(type) ? text : htmlToText(text)).slice(0, opts.maxChars ?? 20_000) || null;
  }
  return null;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', sharp: '♯', flat: '♭', copy: '©' };
const unescape = (s: string) =>
  s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });

/** A page's words as plain text. Spacing inside <pre> is kept, because a chord sheet or tab lives there. */
export function htmlToText(html: string): string {
  const kept: string[] = [];
  const body = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|form)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_a, inner: string) => {
      kept.push(unescape(inner.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')));
      return `\n\u0000${kept.length - 1}\u0000\n`;
    });
  const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1];
  const text = unescape(
    body
      .replace(/<title\b[\s\S]*?<\/title\s*>/i, '')
      .replace(/\s+/g, ' ')
      .replace(/<h([1-6])\b[^>]*>/gi, (_a, n: string) => `\n\n${'#'.repeat(Number(n))} `)
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<(br|\/?(p|div|section|article|tr|h[1-6]|ul|ol|table|blockquote|header|main))\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  );
  return [title ? `# ${unescape(title.replace(/\s+/g, ' ').trim())}` : '', text]
    .join('\n')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(/\u0000(\d+)\u0000/g, (_a, i: string) => `\`\`\`\n${kept[Number(i)].replace(/^\n+|\s+$/g, '')}\n\`\`\``);
}
