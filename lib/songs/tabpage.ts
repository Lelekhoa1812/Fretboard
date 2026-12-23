/**
 * Tabs the coach can point to or read. Songs are found through Songsterr's public search and
 * offered as links the user opens there. A page the user linked is read only on sites that
 * allow it (never Ultimate Guitar or Songsterr, see linkonly.ts); nothing is stored.
 */
import { readPages, siteOf } from '../agent/search';
import { memo } from '../net/memo';
import { looksLikeTab } from '../music/tab';
import { linkOnly } from './linkonly';
import { creditOf, namesSong, titleWords } from './tabqa';

/** A tab read from a page, as text. */
export type TabPage = { ok: true; text: string; site: string; url: string } | { ok: false; reason: string };

const UA = 'FretboardCoach/1.0 (+https://fretboard-mu-two.vercel.app)';
const SEARCH = 'https://www.songsterr.com/api/search';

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

/** A guitar tab found for a song: what it is, and where the user can open it. */
export interface FoundTab {
  title: string;
  artist: string;
  url: string;
  /** Songsterr's own rating of the part, 1 (easy) to 5 or so. */
  difficulty?: number;
  views?: number;
  /** Who arranged it, when the tab is someone's arrangement or cover. */
  arranger?: string;
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'song';

/** One recording of a title: the same name can belong to several songs, or a famous cover. */
export interface SongVersion {
  title: string;
  artist: string;
  /** How often its parts are opened on Songsterr: a fair measure of which one people mean. */
  views: number;
}

/** A song as the public search returns it. */
interface SsSong {
  songId?: number;
  artist?: string;
  title?: string;
  tracks?: Array<{ instrument?: string; difficulty?: number; views?: number; tuning?: number[] }>;
}

export interface TabSearchOptions {
  level?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Other titles the song is known by: English, romanised, original script. */
  aka?: string[];
  /** The user asked to fingerpick it: arrangements beat band tabs. */
  fingerstyle?: boolean;
}

export interface TabSearchResult {
  tabs: FoundTab[];
  versions: SongVersion[];
  /** What was done, for the coach to report honestly. */
  steps: string[];
}

/** A tab page's address, made as Songsterr's API description says: the id finds the page, the slug only reads well. */
export function tabUrl(artist: string, title: string, songId: number): string {
  const slug = `${artist}-${title}`
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s/]+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/^the-/, '')
    .slice(0, 80);
  return `https://www.songsterr.com/a/wsa/${slug || 'song'}-tab-s${songId}`;
}

const FINGER_WORDS = /finger ?style|fingerpick|classical|chord[- ]?melody|solo guitar|guitar solo arrangement|arrangement|\barr\.?\b|guitar cover|acoustic cover|guitar version|guitar ver/i;
const BAND_PART = /\b(bass|drums?|distortion|electric|backing track|vocals?|karaoke|riff)\b/i;

/** Songsterr answers 403 when its access policy declines a caller: take that as final and stop asking. */
let declinedUntil = 0;

/** Songsterr's own search page for a song, for the learner to open: nothing is requested to make it. */
export function searchLink(title: string, artist?: string): { title: string; artist: string; url: string; search: true } {
  return { title, artist: artist ?? '', url: `https://www.songsterr.com/?pattern=${encodeURIComponent(`${artist ?? ''} ${title}`.trim().slice(0, 160))}`, search: true };
}

async function ssSearchNow(q: string, f: typeof fetch, timeoutMs: number, retry = true): Promise<SsSong[]> {
  if (Date.now() < declinedUntil) return [];
  const t0 = Date.now();
  try {
    const res = await f(`${SEARCH}?pattern=${encodeURIComponent(q.slice(0, 160))}&size=20`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    // A busy moment (429, 5xx) gets one more try after a short pause, if there is time for it.
    if ((res.status === 429 || res.status >= 500) && retry && timeoutMs - (Date.now() - t0) > 2_000) {
      await new Promise((r) => setTimeout(r, 600));
      return ssSearchNow(q, f, timeoutMs - (Date.now() - t0), false);
    }
    if (res.status === 403) declinedUntil = Date.now() + 86_400_000;
    if (!res.ok) return [];
    const list = ((await res.json()) as { records?: SsSong[] })?.records;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function ssSearch(q: string, f: typeof fetch, timeoutMs: number): Promise<SsSong[]> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (f !== fetch) return ssSearchNow(q, f, timeoutMs);
  return memo(`ssp:${q}`, 3_600_000, () => ssSearchNow(q, f, timeoutMs));
}

function rank(list: SsSong[], title: string, artist: string | undefined, o: TabSearchOptions, titles: string[]) {
  const matches = list.flatMap((s) => {
    if (!Number.isInteger(s.songId) || !s.title) return [];
    if (!namesSong({ title: s.title, artist: s.artist }, titles, [artist ?? ''])) return [];
    const guitar = (s.tracks ?? []).filter((t) => /guitar/i.test(t.instrument ?? '') && !/bass/i.test(t.instrument ?? '') && (t.tuning?.length ?? 6) === 6);
    if (!guitar.length) return [];
    const acoustic = guitar.filter((t) => /acoustic|nylon|steel|classical/i.test(t.instrument ?? ''));
    const part = (o.fingerstyle && acoustic.length ? acoustic : guitar).reduce((a, t) => ((t.views ?? 0) > (a.views ?? 0) ? t : a));
    const credit = creditOf({ title: s.title, artist: s.artist }, titles, artist);
    return [{ s, part, credit, views: Math.max(0, ...(s.tracks ?? []).map((t) => t.views ?? 0)), solo: guitar.length === (s.tracks ?? []).length }];
  });
  // Recordings of this title, grouped by artist; arrangers and uploads are not artists.
  const byArtist = new Map<string, SongVersion>();
  for (const m of matches) {
    const a = m.credit.artist.trim();
    if (!a || m.credit.arranger || FINGER_WORDS.test(m.s.title!) || /fingerstyle|guitar|cover|misc|traditional|unknown|various/i.test(a) || namesSong({ title: a }, titles)) continue;
    const k = titleWords(a).join(' ');
    const v = byArtist.get(k);
    if (v) v.views += m.views;
    else byArtist.set(k, { title: m.credit.title, artist: a, views: m.views });
  }
  const versions = [...byArtist.values()].sort((a, b) => b.views - a.views).slice(0, 4);
  // With no artist named, the version most people play stands in for it.
  const by = artist ? titleWords(artist) : versions[0] ? titleWords(versions[0].artist) : [];
  const top = Math.max(0, ...matches.map((m) => m.part.views ?? 0));
  const scored = matches.map((m) => {
    const have = new Set([...titleWords(m.s.title!, true), ...titleWords(m.s.artist ?? '')]);
    const artistHit = by.length ? by.filter((w) => have.has(w)).length / by.length : 0;
    const views = m.part.views ?? 0;
    const arranged = FINGER_WORDS.test(m.s.title!);
    const band = BAND_PART.test(m.s.title!) || /electric|distortion|overdrive/i.test(m.part.instrument ?? '');
    // A named artist that this tab does not mention is likely another song of the same name.
    let score = artistHit * 2 - (artist && !artistHit ? 2.5 : 0) + Math.log10(views + 10) * 0.7 - (views < 50 && top > 1000 ? 1 : 0);
    score += o.fingerstyle ? (arranged ? 2 : 0) + (m.solo ? 1 : 0) - (band ? 3 : 0) : (arranged ? 0.5 : 0) - (band ? 1.5 : 0);
    const tab: FoundTab = { title: m.credit.title, artist: m.credit.artist, ...(m.credit.arranger ? { arranger: m.credit.arranger } : {}), url: tabUrl(m.s.artist ?? '', m.s.title!, m.s.songId!), difficulty: m.part.difficulty, views };
    return { score, tab, artistHit };
  });
  scored.sort((a, b) => b.score - a.score);
  // The user named an artist and no tab here mentions them: these are other songs with the same name.
  if (artist && scored.length && !scored.some((x) => x.artistHit > 0)) return { scored: [], versions, otherArtists: scored.length };
  return { scored, versions, otherArtists: 0 };
}

/**
 * Guitar tabs of a song on Songsterr, best first: its public search with the title and artist, the
 * title alone and every other name the song is known by. Only the search is asked; no page is read.
 */
export async function findTabs(title: string, artist: string | undefined, o: TabSearchOptions = {}): Promise<TabSearchResult> {
  const f = o.fetchImpl ?? fetch;
  const titles = [title, ...(o.aka ?? [])].filter((x) => titleWords(x).length).slice(0, 4);
  if (!titles.length) return { tabs: [], versions: [], steps: [] };
  const queries = [...new Set([`${title} ${artist ?? ''}`.trim(), ...(artist ? [title] : []), ...titles.slice(1), ...(o.fingerstyle ? [`${title} fingerstyle`] : [])])].slice(0, 5);
  const pool = new Map<number, SsSong>();
  const ask = (q: string) => ssSearch(q, f, Math.min(o.timeoutMs ?? 6_000, 6_000));
  // The first query goes alone, so a refusal stops the others before they are sent.
  const first = await ask(queries[0]);
  for (const s of [first, ...(await Promise.all(queries.slice(1).map(ask)))].flat()) if (Number.isInteger(s.songId)) pool.set(s.songId!, s);
  const steps = [`Songsterr search: ${queries.map((q) => `"${q}"`).join(', ')}`];
  const ranked = rank([...pool.values()], title, artist, o, titles);
  if (ranked.otherArtists) steps.push(`${ranked.otherArtists} tab${ranked.otherArtists === 1 ? '' : 's'} of the same title by other artists left out`);
  let tabs = ranked.scored.slice(0, 3).map((x) => x.tab);
  // A beginner gets the easiest of the good matches first.
  if (o.level === 'beginner') tabs = [...tabs].sort((a, b) => (a.difficulty ?? 9) - (b.difficulty ?? 9));
  return { tabs, versions: ranked.versions, steps };
}
