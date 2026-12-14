import { memo } from '../net/memo';
/**
 * Loads a tab from a page the user linked, so the card can play the tab they
 * chose rather than an accompaniment built from chords. Only a link the user
 * gave is read (show_tab checks it is in their message); nothing is stored.
 *
 * Ultimate Guitar keeps the tab in the page's own data block, so it is read
 * directly (fast, and only from that site). Any other site is read through the
 * gateway's page reader, so this server never fetches arbitrary addresses.
 */
import { readPages, siteOf, webSearch } from '../agent/search';
import { analyseTab, creditOf, namesSong, segments, titleWords, ARRANGEMENT, type TabCheck } from './tabqa';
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
const UA = 'FretboardCoach/1.0 (+https://fretboard-mu-two.vercel.app)';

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

export async function loadTabPage(url: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch; preferAcoustic?: boolean; strings?: number } = {}): Promise<TabPage> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (opts.fetchImpl) return loadTabPageNow(url, opts);
  return memo(`tab:${url}|${opts.preferAcoustic ? 1 : 0}|${opts.strings ?? 6}`, 6 * 3_600_000, () => loadTabPageNow(url, opts), (p) => p.ok);
}

async function loadTabPageNow(url: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch; preferAcoustic?: boolean; strings?: number } = {}): Promise<TabPage> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: 'That is not a web address.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Only web pages can be read.' };
  const site = siteOf(u.toString());
  const timeoutMs = opts.timeoutMs ?? 10_000;
  if (SONGSTERR.test(u.hostname)) {
    // A bass player gets the song's bass track; with none, the guitar part (the coach places its low notes on the bass).
    if (opts.strings === 4 || opts.strings === 5) {
      const bass = await loadSongsterr(new URL(u), site, timeoutMs, opts.fetchImpl ?? fetch, opts.strings, false);
      if (bass.ok) return bass;
    }
    return loadSongsterr(u, site, timeoutMs, opts.fetchImpl ?? fetch, 6, opts.preferAcoustic);
  }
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

interface SsMeta { songId?: number; revisionId?: number; image?: string; title?: string; artist?: string; defaultTrack?: number; tracks?: Array<{ partId?: number; isGuitar?: boolean; isBassGuitar?: boolean; isDrums?: boolean; isVocalTrack?: boolean; isEmpty?: boolean; tuning?: number[]; instrument?: string }> }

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
export function pickPart(meta: SsMeta, strings: number, preferAcoustic = false): number | null {
  const ok = (t: NonNullable<SsMeta['tracks']>[number]) => !t.isDrums && !t.isVocalTrack && !t.isEmpty && (t.tuning?.length ?? 6) === strings && (strings === 4 || strings === 5 ? !!t.isBassGuitar : !t.isBassGuitar);
  const tracks = meta.tracks ?? [];
  const def = tracks[meta.defaultTrack ?? 0];
  // For fingerstyle, a band tab's acoustic or nylon part is the one to read, not the lead guitar.
  const acoustic = /acoustic|nylon|steel|classical/i;
  if (preferAcoustic && def && !acoustic.test(def.instrument ?? '')) {
    const a = tracks.findIndex((t) => ok(t) && acoustic.test(t.instrument ?? ''));
    if (a >= 0) return tracks[a].partId ?? a;
  }
  if (def && ok(def)) return def.partId ?? meta.defaultTrack ?? 0;
  const i = tracks.findIndex((t) => ok(t) && t.isGuitar !== false);
  return i < 0 ? null : tracks[i].partId ?? i;
}

async function loadSongsterr(u: URL, site: string, timeoutMs: number, f: typeof fetch, strings = 6, preferAcoustic = false): Promise<TabPage> {
  const deadline = Date.now() + timeoutMs;
  try {
    u.protocol = 'https:';
    const res = await f(u.toString(), { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    if (res.url && !SONGSTERR.test(new URL(res.url).hostname)) return { ok: false, reason: 'The page redirected to another site.' };
    if (!res.ok) return { ok: false, reason: `The site answered ${res.status}.` };
    const meta = readSongsterrPage((await res.text()).slice(0, MAX_BYTES));
    if (!meta || !Number.isInteger(meta.songId) || !Number.isInteger(meta.revisionId) || !/^[\w.-]+$/.test(meta.image ?? '')) return { ok: false, reason: 'No tab data on that page.' };
    const part = pickPart(meta, strings, preferAcoustic);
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
  /** Who arranged it, when the tab is someone's arrangement or cover. */
  arranger?: string;
  /** What the tab turned out to be when it was loaded and checked. */
  check?: TabCheck;
}

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'song';

/** One recording of a title: the same name can belong to several songs, or a famous cover. */
export interface SongVersion {
  title: string;
  artist: string;
  /** How often its guitar parts are opened on Songsterr: a fair measure of which one people mean. */
  views: number;
}

/** A song entry as Songsterr's search and song endpoints return it. */
interface SsSong {
  songId?: number;
  artist?: string;
  title?: string;
  isJunk?: boolean;
  tracks?: Array<{ instrument?: string; difficulty?: number; views?: number; tuning?: number[] }>;
}

export interface TabSearchOptions {
  level?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Other titles the song is known by: English, romanised, original script. */
  aka?: string[];
  /** The user asked to fingerpick it: arrangements beat band tabs, and the acoustic part is read. */
  fingerstyle?: boolean;
  /** Search the web (Songsterr pages only) when Songsterr's own search finds too little. */
  deep?: boolean;
  /** Load the best few and check what they really are before offering one. */
  verify?: boolean;
  webSearchImpl?: typeof webSearch;
}

export interface TabSearchResult {
  tabs: FoundTab[];
  versions: SongVersion[];
  /** Titles the song turned out to be known by, from the pages found. */
  aliases: string[];
  /** What was done, for the coach to report honestly. */
  steps: string[];
  /** Tabs loaded while checking, so the card does not load them again. */
  loaded: Map<string, TabPage>;
}

const SS = 'https://www.songsterr.com/api';
const FINGER_WORDS = /finger ?style|fingerpick|classical|chord[- ]?melody|solo guitar|guitar solo arrangement|arrangement|\barr\.?\b|guitar cover|acoustic cover|guitar version|guitar ver/i;
const BAND_PART = /\b(bass|drums?|distortion|electric|backing track|vocals?|karaoke|riff)\b/i;

async function ssPattern(q: string, f: typeof fetch, timeoutMs: number, retry = true): Promise<SsSong[]> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (f !== fetch) return ssPatternNow(q, f, timeoutMs, retry);
  return memo(`ssp:${q}`, 3_600_000, () => ssPatternNow(q, f, timeoutMs, retry));
}

async function ssPatternNow(q: string, f: typeof fetch, timeoutMs: number, retry = true): Promise<SsSong[]> {
  const t0 = Date.now();
  try {
    const res = await f(`${SS}/songs?pattern=${encodeURIComponent(q.slice(0, 160))}&size=20`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    // A busy moment (429, 5xx) gets one more try after a short pause, if there is time for it.
    if ((res.status === 429 || res.status >= 500) && retry && timeoutMs - (Date.now() - t0) > 2_000) {
      await new Promise((r) => setTimeout(r, 600));
      return ssPatternNow(q, f, timeoutMs - (Date.now() - t0), false);
    }
    if (!res.ok) return [];
    const list = (await res.json()) as SsSong[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function ssSong(id: number, f: typeof fetch, timeoutMs: number): Promise<SsSong | null> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (f !== fetch) return ssSongNow(id, f, timeoutMs);
  return memo(`sss:${id}`, 6 * 3_600_000, () => ssSongNow(id, f, timeoutMs));
}

async function ssSongNow(id: number, f: typeof fetch, timeoutMs: number): Promise<SsSong | null> {
  try {
    const res = await f(`${SS}/song/${id}`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const s = (await res.json()) as SsSong;
    return Number.isInteger(s?.songId) ? s : null;
  } catch {
    return null;
  }
}

/** Songsterr song ids in web results: guitar tab pages only, not drum, bass, vocal or backing-track pages. */
export function songsterrIds(hits: Array<{ url: string; title?: string }>): Array<{ id: number; title: string }> {
  const out: Array<{ id: number; title: string }> = [];
  for (const h of hits) {
    let u: URL;
    try {
      u = new URL(h.url);
    } catch {
      continue;
    }
    if (!SONGSTERR.test(u.hostname)) continue;
    const m = /\/a\/wsa\/([^/?#]*?)-s(\d+)(?:t\d+)?$/.exec(u.pathname);
    if (!m || /(^|-)(drum|bass|vocal|backing|sheet)(-|$)/.test(m[1])) continue;
    const id = Number(m[2]);
    if (!out.some((x) => x.id === id)) out.push({ id, title: (h.title ?? '').replace(/\s*(Tab|Chords)?\s*by\s.*$|\s*\|\s*Songsterr.*$/i, '').trim() });
  }
  return out;
}

/** Other names a song goes by, read from tab titles that name it ("Always With Me | いつも何度でも"). */
const OTHER_SCRIPT = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
function aliasesIn(entries: Array<{ title: string; artist?: string }>, known: string[], artist?: string): string[] {
  const out: string[] = [];
  // Only a name in the other script counts ("いつも何度でも" for "Always With Me"): a part in the same
  // script beside the title is as often the artist, the film or the arranger as another name.
  const cjk = known.some((k) => OTHER_SCRIPT.test(k));
  const latin = known.some((k) => /[a-z]/i.test(k));
  const notName = [...titleWords(artist ?? '')];
  for (const e of entries) {
    // Bracketed parts are films, albums and descriptions, not other names.
    const clean = e.title.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, '');
    if (!namesSong({ title: clean }, known)) continue;
    const by = [...notName, ...titleWords(e.artist ?? '')];
    for (const seg of segments(clean)) {
      const w = titleWords(seg);
      const isCjk = OTHER_SCRIPT.test(seg);
      const isLatin = /[a-z]/i.test(seg);
      if (!w.length || (isCjk && isLatin) || w.every((x) => ARRANGEMENT.test(x)) || w.some((x) => by.includes(x)) || namesSong({ title: seg }, known)) continue;
      if (!((isCjk && latin && !cjk) || (isLatin && cjk && !latin))) continue;
      const name = seg.replace(/\s*[-–]\s*(fingerstyle|guitar|cover|tab).*$/i, '').trim();
      if (w.length <= 6 && !out.some((o) => titleWords(o).join(' ') === w.join(' '))) out.push(name);
    }
  }
  return out.slice(0, 3);
}

function rank(list: SsSong[], title: string, artist: string | undefined, o: TabSearchOptions, titles: string[]) {
  const matches = list.flatMap((s) => {
    if (!Number.isInteger(s.songId) || s.isJunk || !s.title) return [];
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
    const tab: FoundTab = { title: m.credit.title, artist: m.credit.artist, ...(m.credit.arranger ? { arranger: m.credit.arranger } : {}), url: `https://www.songsterr.com/a/wsa/${slug(`${m.s.artist ?? ''} ${m.s.title}`)}-tab-s${m.s.songId}`, difficulty: m.part.difficulty, views };
    return { score, tab, artistHit };
  });
  scored.sort((a, b) => b.score - a.score);
  // The user named an artist and no tab here mentions them: these are other songs with the same name.
  if (artist && scored.length && !scored.some((x) => x.artistHit > 0)) return { scored: [], versions, otherArtists: scored.length };
  return { scored, versions, otherArtists: 0 };
}

/**
 * Finds a note-for-note guitar tab of a song on Songsterr, as deep as it
 * needs to go: Songsterr's own search with the title, the title alone and
 * every other name it is known by; then, when that finds too little, a web
 * search of Songsterr's pages (which knows romanised and original-script
 * titles), whose pages name more aliases to search again. Only Songsterr is
 * ever read. With verify, the best few are loaded and checked: the right song,
 * and for a fingerstyle request an arrangement with bass and melody rather
 * than a lead line or strummed chords.
 */
/** The song id in a Songsterr tab link, whatever the slug before it says. */
export function songsterrIdOf(url: string): number | null {
  const m = /songsterr\.com\/a\/wsa\/[^?#]*?-s(\d+)(?:t\d+)?(?:[?#]|$)/i.exec(url);
  return m ? Number(m[1]) : null;
}

export async function findTabs(title: string, artist: string | undefined, o: TabSearchOptions = {}): Promise<TabSearchResult> {
  const f = o.fetchImpl ?? fetch;
  const t0 = Date.now();
  const budget = o.timeoutMs ?? 6_000;
  const left = () => Math.max(1_500, budget - (Date.now() - t0));
  const titles = [title, ...(o.aka ?? [])].filter((x) => titleWords(x).length).slice(0, 4);
  const loaded = new Map<string, TabPage>();
  if (!titles.length) return { tabs: [], versions: [], aliases: [], steps: [], loaded };
  const steps: string[] = [];
  const pool = new Map<number, SsSong>();
  const add = (xs: Array<SsSong | null>) => xs.forEach((x) => x && Number.isInteger(x.songId) && !pool.has(x.songId!) && pool.set(x.songId!, x));
  const queries = [...new Set([`${title} ${artist ?? ''}`.trim(), ...(artist ? [title] : []), ...titles.slice(1), ...(o.fingerstyle ? [`${title} fingerstyle`] : [])])].slice(0, 5);
  add((await Promise.all(queries.map((q) => ssPattern(q, f, Math.min(left(), 6_000))))).flat());
  steps.push(`Songsterr search: ${queries.map((q) => `"${q}"`).join(', ')}`);
  let aliases: string[] = [];
  let ranked = rank([...pool.values()], title, artist, o, titles);

  // What each of the best few really is: loaded once, then kept for the card.
  const checks = new Map<string, { right: boolean; check: TabCheck } | null>();
  const verify = async () => {
    const todo = ranked.scored.slice(0, 3).filter((x) => !checks.has(x.tab.url));
    if (!todo.length || left() < 2_000) return;
    const known = [...titles, ...aliases];
    await Promise.all(
      todo.map(async (x) => {
        const page = await loadTabPage(x.tab.url, { timeoutMs: Math.min(left(), 9_000), fetchImpl: o.fetchImpl, preferAcoustic: o.fingerstyle });
        if (!page.ok || !page.tab) return checks.set(x.tab.url, null);
        loaded.set(x.tab.url, page);
        checks.set(x.tab.url, { right: namesSong({ title: page.title ?? '', artist: page.artist }, known, [artist ?? '']), check: analyseTab(page.tab) });
      }),
    );
    steps.push(`loaded and checked ${todo.length} tab${todo.length === 1 ? '' : 's'}`);
  };
  const fits = () => ranked.scored.some((x) => checks.get(x.tab.url)?.check.texture === 'fingerstyle' && checks.get(x.tab.url)?.right);
  if (o.verify) await verify();

  // Too little, or (for fingerstyle) nothing that is really an arrangement: search the web's index of Songsterr's pages.
  if (o.deep && (ranked.scored.length < 2 || (o.verify && o.fingerstyle && !fits())) && left() > 4_000) {
    const search = o.webSearchImpl ?? webSearch;
    const q = `${titles.join(' ')} ${artist ?? ''} ${o.fingerstyle ? 'fingerstyle ' : ''}guitar tab`.replace(/\s+/g, ' ').trim();
    const web = await search(q, { numResults: 8, includeDomains: ['songsterr.com'], timeoutMs: Math.min(left() - 1_000, 12_000), fetchImpl: o.fetchImpl });
    steps.push(`web search of songsterr.com: "${q}"${web.ok ? '' : ' (failed)'}`);
    if (web.ok) {
      const found = songsterrIds(web.hits);
      aliases = aliasesIn([...found.map((x) => ({ title: x.title })), ...[...pool.values()].map((s) => ({ title: s.title ?? '', artist: s.artist }))], titles, artist).filter((a) => !titles.some((t) => titleWords(t).join(' ') === titleWords(a).join(' ')));
      const ids = found.filter((x) => !pool.has(x.id)).slice(0, 6);
      add((await Promise.all([...ids.map((x) => ssSong(x.id, f, Math.min(left(), 5_000))), ...aliases.slice(0, 2).map((a) => ssPattern(`${a} ${artist ?? ''}`.trim(), f, Math.min(left(), 5_000)))])).flat());
      if (aliases.length) steps.push(`also known as ${aliases.map((a) => `"${a}"`).join(', ')}`);
      ranked = rank([...pool.values()], title, artist, o, [...titles, ...aliases]);
      if (o.verify) await verify();
    }
  }
  if (ranked.otherArtists) steps.push(`${ranked.otherArtists} tab${ranked.otherArtists === 1 ? '' : 's'} of the same title by other artists left out`);

  const scoreAll = () => {
    const out = ranked.scored.flatMap((x) => {
      const c = checks.get(x.tab.url);
      if (c && !c.right) return []; // the page turned out to be another song
      if (!c) return [{ ...x, score: x.score - (o.verify && o.fingerstyle ? 1 : 0) }];
      const t = c.check.texture;
      const fit = o.fingerstyle ? { fingerstyle: 3, melody: -1.5, strummed: -2, sparse: -3 }[t] : { fingerstyle: 0.5, melody: 0, strummed: 0, sparse: -2 }[t];
      return [{ ...x, score: x.score + fit - (c.check.excerpt ? 1.5 : 0), tab: { ...x.tab, check: c.check } }];
    });
    return out.sort((a, b) => b.score - a.score);
  };
  let tabs = scoreAll();
  // Whatever rose to the top unchecked is checked too, so the first offer has been looked at.
  for (let round = 0; o.verify && round < 2 && tabs.slice(0, 2).some((x) => !checks.has(x.tab.url)) && left() > 2_500; round++) {
    ranked = { ...ranked, scored: tabs.map((x) => ranked.scored.find((r) => r.tab.url === x.tab.url)!).filter(Boolean) };
    await verify();
    tabs = scoreAll();
  }
  // A fingerstyle request with a real arrangement found offers only real arrangements: no melody line to choose.
  if (o.verify && o.fingerstyle && tabs.some((x) => x.tab.check?.texture === 'fingerstyle')) tabs = tabs.filter((x) => x.tab.check?.texture === 'fingerstyle');
  // A tab far shorter than another of the same song is a part of it (an intro, a chorus), not the piece.
  const longest = Math.max(0, ...tabs.map((x) => x.tab.check?.bars ?? 0));
  tabs = tabs.map((x) => (x.tab.check && !x.tab.check.excerpt && x.tab.check.bars < longest * 0.35 ? { ...x, score: x.score - 1.5, tab: { ...x.tab, check: { ...x.tab.check, excerpt: true } } } : x));
  tabs.sort((a, b) => b.score - a.score);
  let out = tabs.slice(0, 3).map((x) => x.tab);
  // A beginner gets the easiest of the good matches first, among those of the same kind.
  if (o.level === 'beginner') out = [...out].sort((a, b) => (a.check && b.check && a.check.texture !== b.check.texture ? 0 : (a.difficulty ?? 9) - (b.difficulty ?? 9)));
  return { tabs: out, versions: ranked.versions, aliases, steps, loaded };
}

/** Songsterr's own search only, for a quick look: the best matches, easiest first for a beginner. */
export async function searchSongsterr(title: string, artist: string | undefined, opts: TabSearchOptions = {}): Promise<FoundTab[]> {
  return (await findTabs(title, artist, opts)).tabs;
}

/** As searchSongsterr, and also which artists have a song of this title, most played first. */
export async function searchSongsterrFull(title: string, artist: string | undefined, opts: TabSearchOptions = {}): Promise<{ tabs: FoundTab[]; versions: SongVersion[] }> {
  const r = await findTabs(title, artist, opts);
  return { tabs: r.tabs, versions: r.versions };
}
