/**
 * Loads a tab from a page the user linked, so the card can play the tab they
 * chose rather than an accompaniment built from chords. Only a link the user
 * gave is read (show_tab checks it is in their message); nothing is stored.
 *
 * Ultimate Guitar keeps the tab in the page's own data block, so it is read
 * directly (fast, and only from that site). Any other site is read through the
 * gateway's page reader, so this server never fetches arbitrary addresses.
 */
import { readPages, siteOf } from '../agent/search';
import { gunzipSync } from 'node:zlib';
import { looksLikeTab, type Tab } from '../music/tab';
import { readSongsterrTrack, type SsTrack } from './songsterr';

/** A tab read from a page: as text (most sites) or as notes already placed (Songsterr). */
export type TabPage =
  | { ok: true; text?: string; tab?: Tab; capo?: number; bpm?: number; tuning?: number[]; title?: string; artist?: string; site: string; url: string }
  | { ok: false; reason: string };

const DIRECT = /(^|\.)ultimate-guitar\.com$/i;
const SONGSTERR = /(^|\.)songsterr\.com$/i;
/** Where Songsterr serves each part's note data (fixed, so no address comes from the page). */
const SONGSTERR_DATA = 'https://dqsljvtekg760.cloudfront.net';
const MAX_BYTES = 3_000_000;
const UA = 'FretboardCoach/1.0 (+https://fretboard-ten.vercel.app)';

/** A tab-site link in the user's text, if any. */
export function tabLinkIn(text: string): string | null {
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    try {
      const u = new URL(m[0]);
      if (DIRECT.test(u.hostname) && /\/tab\//.test(u.pathname)) return u.toString();
      if (SONGSTERR.test(u.hostname) && /-s\d+/.test(u.pathname)) return u.toString();
      if (/tab/i.test(u.hostname + u.pathname)) return u.toString();
    } catch {
      // not a URL
    }
  }
  return null;
}

const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };
function unescapeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? all,
  );
}

/** The tab text from an Ultimate Guitar page's data block, with its markup removed. */
export function readUltimateGuitar(page: string): { text: string; title?: string; artist?: string; type?: string } | null {
  const m = /class="js-store"\s+data-content="([^"]*)"/.exec(page);
  if (!m) return null;
  try {
    const data = JSON.parse(unescapeHtml(m[1])) as { store?: { page?: { data?: { tab?: { song_name?: string; artist_name?: string; type?: string }; tab_view?: { wiki_tab?: { content?: string } } } } } };
    const d = data.store?.page?.data;
    const raw = d?.tab_view?.wiki_tab?.content;
    if (typeof raw !== 'string') return null;
    const text = raw.replace(/\r/g, '').replace(/\[\/?tab\]/g, '').replace(/\[ch\]([^[]*)\[\/ch\]/g, '$1');
    return { text, title: d?.tab?.song_name, artist: d?.tab?.artist_name, type: d?.tab?.type };
  } catch {
    return null;
  }
}

export async function loadTabPage(url: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<TabPage> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: 'That is not a web address.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web pages can be read.' };
  const site = siteOf(u.toString());
  const timeoutMs = opts.timeoutMs ?? 10_000;
  if (SONGSTERR.test(u.hostname)) return loadSongsterr(u, site, timeoutMs, opts.fetchImpl ?? fetch);
  if (DIRECT.test(u.hostname)) {
    try {
      u.protocol = 'https:';
      const res = await (opts.fetchImpl ?? fetch)(u.toString(), { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
      // A redirect must stay on the same site.
      if (res.url && !DIRECT.test(new URL(res.url).hostname)) return { ok: false, reason: 'The page redirected to another site.' };
      if (!res.ok) return { ok: false, reason: `The site answered ${res.status}.` };
      const html = (await res.text()).slice(0, MAX_BYTES);
      const got = readUltimateGuitar(html);
      if (!got) return { ok: false, reason: 'No tab on that page (it may need a sign-in, or be a Pro or video tab).' };
      if (!looksLikeTab(got.text)) return { ok: false, reason: got.type && /chord/i.test(got.type) ? 'That page is a chord sheet, not a tab: it has chords and lyrics but no tab lines.' : 'That page has no tab lines to read.' };
      return { ok: true, text: got.text, title: got.title, artist: got.artist, site, url: u.toString() };
    } catch (err) {
      return { ok: false, reason: (err as Error)?.name === 'TimeoutError' ? 'The site took too long to answer.' : 'The page could not be loaded.' };
    }
  }
  const pages = await readPages([u.toString()], { timeoutMs, maxChars: 60_000, fetchImpl: opts.fetchImpl });
  const text = pages.get(u.toString());
  if (!text) return { ok: false, reason: 'The page could not be read.' };
  if (!looksLikeTab(text)) return { ok: false, reason: 'That page has no tab lines to read.' };
  return { ok: true, text, site, url: u.toString() };
}

interface SsMeta { songId?: number; revisionId?: number; image?: string; title?: string; artist?: string; defaultTrack?: number; tracks?: Array<{ partId?: number; isGuitar?: boolean; isBassGuitar?: boolean; isDrums?: boolean; isVocalTrack?: boolean; isEmpty?: boolean; tuning?: number[] }> }

/** The song's details from a Songsterr page's state block. */
export function readSongsterrPage(html: string): SsMeta | null {
  const m = /<script id="state" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    const state = JSON.parse(m[1]) as { meta?: { current?: SsMeta } };
    return state.meta?.current ?? null;
  } catch {
    return null;
  }
}

/** The guitar part to read: the page's default if it is a guitar, else the first guitar with notes. */
export function pickPart(meta: SsMeta, strings: number): number | null {
  const ok = (t: NonNullable<SsMeta['tracks']>[number]) => !t.isDrums && !t.isVocalTrack && !t.isEmpty && (t.tuning?.length ?? 6) === strings && (strings === 4 || strings === 5 ? !!t.isBassGuitar : !t.isBassGuitar);
  const tracks = meta.tracks ?? [];
  const def = tracks[meta.defaultTrack ?? 0];
  if (def && ok(def)) return def.partId ?? meta.defaultTrack ?? 0;
  const i = tracks.findIndex((t) => ok(t) && t.isGuitar !== false);
  return i < 0 ? null : tracks[i].partId ?? i;
}

async function loadSongsterr(u: URL, site: string, timeoutMs: number, f: typeof fetch, strings = 6): Promise<TabPage> {
  const deadline = Date.now() + timeoutMs;
  try {
    u.protocol = 'https:';
    const res = await f(u.toString(), { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    if (res.url && !SONGSTERR.test(new URL(res.url).hostname)) return { ok: false, reason: 'The page redirected to another site.' };
    if (!res.ok) return { ok: false, reason: `The site answered ${res.status}.` };
    const meta = readSongsterrPage((await res.text()).slice(0, MAX_BYTES));
    if (!meta || !Number.isInteger(meta.songId) || !Number.isInteger(meta.revisionId) || !/^[\w.-]+$/.test(meta.image ?? '')) return { ok: false, reason: 'No tab data on that page.' };
    const part = pickPart(meta, strings);
    if (part === null) return { ok: false, reason: 'That song has no guitar part to read.' };
    const data = await f(`${SONGSTERR_DATA}/${meta.songId}/${meta.revisionId}/${meta.image}/${part}.json`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(Math.max(2_000, deadline - Date.now())) });
    if (!data.ok) return { ok: false, reason: 'The tab data could not be loaded.' };
    let bytes = Buffer.from(await data.arrayBuffer());
    if (bytes.length > MAX_BYTES) return { ok: false, reason: 'The tab data is too large.' };
    // The data is served gzipped, sometimes without saying so.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes, { maxOutputLength: 20_000_000 });
    const got = readSongsterrTrack(JSON.parse(bytes.toString('utf8')) as SsTrack, strings);
    if ('error' in got) return { ok: false, reason: got.error };
    return { ok: true, tab: got.tab, capo: got.capo, bpm: got.bpm, tuning: got.tuning, title: meta.title, artist: meta.artist, site, url: u.toString() };
  } catch (err) {
    return { ok: false, reason: (err as Error)?.name === 'TimeoutError' ? 'The site took too long to answer.' : 'The page could not be loaded.' };
  }
}

/** A guitar tab found for a song: what it is, and where the card can load it. */
export interface FoundTab {
  title: string;
  artist: string;
  url: string;
  /** Songsterr's own rating of the part, 1 (easy) to 5 or so. */
  difficulty?: number;
  views?: number;
}

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !['the', 'and', 'of', 'a', 'in', 'tab', 'tabs', 'by', 'ft', 'feat'].includes(w));
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'song';

/** One recording of a title: the same name can belong to several songs, or a famous cover. */
export interface SongVersion {
  title: string;
  artist: string;
  /** How often its guitar parts are opened on Songsterr: a fair measure of which one people mean. */
  views: number;
}

/**
 * Looks a song up in Songsterr's index for a guitar part with the notes
 * written out. Only Songsterr's own search is asked (a fixed address), with
 * the song's title and artist; the best matches come back, easiest first for
 * a beginner. Nothing is read from the tab itself until the card loads it.
 */
export async function searchSongsterr(title: string, artist: string | undefined, opts: { level?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<FoundTab[]> {
  return (await searchSongsterrFull(title, artist, opts)).tabs;
}

/** As searchSongsterr, and also which artists have a song of exactly this title, most played first. */
export async function searchSongsterrFull(
  title: string,
  artist: string | undefined,
  opts: { level?: string; timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ tabs: FoundTab[]; versions: SongVersion[] }> {
  const none = { tabs: [], versions: [] };
  const f = opts.fetchImpl ?? fetch;
  const want = words(title);
  if (!want.length) return none;
  try {
    const q = encodeURIComponent(`${title} ${artist ?? ''}`.trim().slice(0, 160));
    const res = await f(`https://www.songsterr.com/api/songs?pattern=${q}&size=20`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(opts.timeoutMs ?? 6_000) });
    if (!res.ok) return none;
    const list = (await res.json()) as Array<{ songId?: number; artist?: string; title?: string; isJunk?: boolean; tracks?: Array<{ instrument?: string; difficulty?: number; views?: number; tuning?: number[] }> }>;
    if (!Array.isArray(list)) return none;
    // Words beyond the title are fine when they describe the arrangement; any other word means another song.
    const ARR = /^(fingerstyle|fingerpicking|acoustic|guitar|classical|classic|solo|cover|version|ver|arr|arrangement|easy|simple|intro|verse|chorus|tab|full|ost|theme|instrumental|standard|drop|tuning|capo|live|remastered|official|nylon|steel|[a-g]|\d+)$/;
    const matches = list.flatMap((s) => {
      if (!Number.isInteger(s.songId) || s.isJunk || !s.title) return [];
      const have = new Set([...words(s.title), ...words(s.artist ?? '')]);
      // Every word of the title must be there: "Perfect" must not match "Perfect Strangers".
      if (!want.every((w) => have.has(w))) return [];
      const guitar = (s.tracks ?? []).filter((t) => /guitar/i.test(t.instrument ?? '') && !/bass/i.test(t.instrument ?? '') && (t.tuning?.length ?? 6) === 6);
      if (!guitar.length) return [];
      const part = guitar.reduce((a, t) => ((t.views ?? 0) > (a.views ?? 0) ? t : a), guitar[0]);
      const extraTitle = words(s.title).filter((w) => !want.includes(w) && !ARR.test(w));
      return [{ s, have, part, extraTitle, views: Math.max(0, ...(s.tracks ?? []).map((t) => t.views ?? 0)) }];
    });
    // Recordings of exactly this title, grouped by artist; an arranger's upload ("Fingerstyle Guitar") is not an artist.
    const byArtist = new Map<string, SongVersion>();
    for (const m of matches) {
      const a = (m.s.artist ?? '').trim();
      if (!a || m.extraTitle.length || /fingerstyle|guitar|cover|misc|traditional|unknown|various/i.test(a)) continue;
      const k = words(a).join(' ');
      const v = byArtist.get(k);
      if (v) v.views += m.views;
      else byArtist.set(k, { title: m.s.title!, artist: a, views: m.views });
    }
    const versions = [...byArtist.values()].sort((a, b) => b.views - a.views).slice(0, 4);
    // With no artist named, the version most people play stands in for it.
    const by = artist ? words(artist) : versions[0] ? words(versions[0].artist) : [];
    const scored = matches.map((m) => {
      const extra = m.extraTitle.filter((w) => !by.includes(w)).length;
      const artistHit = by.length ? by.filter((w) => m.have.has(w)).length / by.length : 0;
      const fingerstyle = /fingerstyle|acoustic|solo|guitar|arrangement/i.test(m.s.title!) || (m.s.tracks?.length ?? 0) === 1;
      const score = artistHit * 3 + (fingerstyle ? 1.5 : 0) - extra * 2 + Math.log10((m.part.views ?? 0) + 10) * 0.6;
      return { score, tab: { title: m.s.title!, artist: m.s.artist ?? '', url: `https://www.songsterr.com/a/wsa/${slug(`${m.s.artist ?? ''} ${m.s.title}`)}-tab-s${m.s.songId}`, difficulty: m.part.difficulty, views: m.part.views } as FoundTab };
    });
    scored.sort((a, b) => b.score - a.score);
    const tabs = scored.slice(0, 3).map((x) => x.tab);
    // A beginner gets the easiest of the good matches first.
    if (opts.level === 'beginner') tabs.sort((a, b) => (a.difficulty ?? 9) - (b.difficulty ?? 9));
    return { tabs, versions };
  } catch {
    return none;
  }
}
