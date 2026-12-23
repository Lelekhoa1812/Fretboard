/**
 * Tabs the coach can point to or read. For a song it gives a link to Songsterr's search page,
 * which the user opens themselves: the app asks Songsterr for nothing. A page the user linked is
 * read only on sites that allow it (never Ultimate Guitar or Songsterr, see linkonly.ts);
 * nothing is stored.
 */
import { readPages, siteOf } from '../agent/search';
import { looksLikeTab } from '../music/tab';
import { linkOnly } from './linkonly';

/** A tab read from a page, as text. */
export type TabPage = { ok: true; text: string; site: string; url: string } | { ok: false; reason: string };

/** Songsterr's own search page for a song, for the user to open: nothing is requested to make it. */
export function searchLink(title: string, artist?: string): { title: string; artist: string; url: string; search: true } {
  return { title, artist: artist ?? '', url: `https://www.songsterr.com/?pattern=${encodeURIComponent(`${artist ?? ''} ${title}`.trim().slice(0, 160))}`, search: true };
}

/** A tab-site link in the user's text, if any. */
export function tabLinkIn(text: string): string | null {
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    try {
      const u = new URL(m[0]);
      if (linkOnly(u.toString()) && (/\/tab\//.test(u.pathname) || /-s\d+/.test(u.pathname))) return u.toString();
      if (/tab/i.test(u.hostname + u.pathname)) return u.toString();
    } catch {
      // not a URL
    }
  }
  return null;
}

export async function loadTabPage(url: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<TabPage> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: 'That is not a web address.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web pages can be read.' };
  if (linkOnly(u.toString())) return { ok: false, reason: 'This site does not allow apps to read its pages.' };
  const pages = await readPages([u.toString()], { timeoutMs: opts.timeoutMs ?? 10_000, maxChars: 60_000, fetchImpl: opts.fetchImpl });
  const text = pages.get(u.toString());
  if (!text) return { ok: false, reason: 'The page could not be read.' };
  if (!looksLikeTab(text)) return { ok: false, reason: 'That page has no tab lines to read.' };
  return { ok: true, text, site: siteOf(u.toString()), url: u.toString() };
}
