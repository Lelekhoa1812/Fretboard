import { memo } from '../net/memo';
import { namesSong } from './tabqa';

/**
 * Ultimate Guitar's own search and chord pages, read directly. Players rate each
 * version, so the coach can pick the transcription most players trust and say so
 * ("rated 4.9 by 35,000 players"), without depending on a general web search.
 * Lyrics on these pages are dropped later by the chord-sheet reader, in code.
 */

const UA = 'FretboardCoach/1.0 (+https://fretboard-mu-two.vercel.app)';
const SEARCH = 'https://www.ultimate-guitar.com/search.php';

export interface UgVersion {
  url: string;
  song: string;
  artist: string;
  type: 'Chords' | 'Ukulele Chords' | 'Tabs';
  version: number;
  rating: number;
  votes: number;
}

export interface UgSheet {
  url: string;
  song: string;
  artist: string;
  /** The sheet as plain text: chord names over their lines, section labels kept. */
  text: string;
  capo?: number;
  key?: string;
  tuning?: string;
  rating: number;
  votes: number;
  /** Strumming the transcriber wrote down, per part: one bar, "D", "U" or "-" per step. */
  strums?: UgStrum[];
}

export interface UgStrum {
  part: string;
  /** Steps per beat: 2 (eighths) or 4 (sixteenths); 3 for triplets. */
  perBeat: 2 | 3 | 4;
  pattern: string;
  bpm?: number;
}

/**
 * UG's strumming data: one entry per step (1 down, 101 up, 202 no strum). A code it uses for anything
 * else (a mute, an accent) is not guessed at: that part is left out.
 */
export function ugStrums(raw: unknown): UgStrum[] {
  if (!Array.isArray(raw)) return [];
  const out: UgStrum[] = [];
  for (const s of raw as Array<Record<string, unknown>>) {
    const measures = Array.isArray(s.measures) ? (s.measures as Array<{ measure?: number }>).map((m) => m.measure) : [];
    const den = Number(s.denuminator ?? s.denominator);
    const perBeat = s.is_triplet ? 3 : den === 16 ? 4 : den === 8 ? 2 : 0;
    if (!perBeat || !measures.length) continue;
    const steps = measures.map((m) => (m === 1 ? 'D' : m === 101 ? 'U' : m === 202 ? '-' : null));
    if (steps.some((x) => x === null) || !steps.includes('D')) continue;
    // One bar of 4/4 (or of 3/4 when that is what it holds).
    if (steps.length !== perBeat * 4 && steps.length !== perBeat * 3) continue;
    const bpm = Number(s.bpm);
    out.push({ part: String(s.part ?? '').slice(0, 60), perBeat: perBeat as 2 | 3 | 4, pattern: steps.join(''), ...(bpm >= 40 && bpm <= 240 ? { bpm } : {}) });
  }
  return out.slice(0, 4);
}

/** The JSON a UG page carries in its `js-store` element. */
export function ugStore(html: string): unknown {
  const m = /class="js-store"\s+data-content="([^"]*)"/.exec(html);
  if (!m) return null;
  const decoded = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  try {
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

/**
 * A rating that weighs how many players voted: 4.9 from 8 votes counts for less than 4.8 from
 * 30,000 (the mean is pulled towards a typical 4.2 by 30 imaginary votes).
 */
export function ugScore(v: { rating: number; votes: number }): number {
  return (v.rating * v.votes + 4.2 * 30) / (v.votes + 30) + Math.log10(v.votes + 1) * 0.15;
}

async function get(url: string, f: typeof fetch, timeoutMs: number): Promise<string | null> {
  try {
    const res = await f(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

/** Public chord versions of this song on Ultimate Guitar, best rated first. Paid and "official" versions are left out. */
export async function ugSearch(title: string, artist: string | undefined, o: { fetchImpl?: typeof fetch; timeoutMs?: number; titles?: string[] } = {}): Promise<UgVersion[]> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (o.fetchImpl) return ugSearchNow(title, artist, o);
  return memo(`ugs:${title}|${artist ?? ''}|${(o.titles ?? []).join('|')}`, 3_600_000, () => ugSearchNow(title, artist, o));
}

async function ugSearchNow(title: string, artist: string | undefined, o: { fetchImpl?: typeof fetch; timeoutMs?: number; titles?: string[] } = {}): Promise<UgVersion[]> {
  // UG's search treats "The" in "The Beatles" as words to match and can return other songs entirely,
  // so the artist goes in without it; when nothing matches, the title alone is searched and the artist
  // is still checked on every result.
  const who = artist?.replace(/^the\s+/i, '').trim();
  const deadline = Date.now() + (o.timeoutMs ?? 6_000);
  const found = await ugQuery(`${title} ${who ?? ''}`, title, artist, o, deadline - Date.now());
  if (found.length || !who) return found;
  const left = deadline - Date.now();
  return left > 1_000 ? ugQuery(title, title, artist, o, left) : [];
}

async function ugQuery(query: string, title: string, artist: string | undefined, o: { fetchImpl?: typeof fetch; titles?: string[] }, timeoutMs: number): Promise<UgVersion[]> {
  const q = query.trim().slice(0, 120);
  const html = await get(`${SEARCH}?search_type=title&value=${encodeURIComponent(q)}`, o.fetchImpl ?? fetch, timeoutMs);
  const store = html ? (ugStore(html) as { store?: { page?: { data?: { results?: Array<Record<string, unknown>> } } } } | null) : null;
  const results = store?.store?.page?.data?.results ?? [];
  const titles = o.titles?.length ? o.titles : [title];
  return results
    .filter((r) => r.tab_access_type === 'public' && typeof r.tab_url === 'string' && /^https:\/\/tabs\.ultimate-guitar\.com\/tab\//.test(r.tab_url as string))
    .filter((r) => r.type === 'Chords' || r.type === 'Ukulele Chords' || r.type === 'Tabs')
    .map((r) => ({
      url: r.tab_url as string,
      song: String(r.song_name ?? ''),
      artist: String(r.artist_name ?? ''),
      type: r.type as UgVersion['type'],
      version: Number(r.version ?? 1),
      rating: Number(r.rating ?? 0),
      votes: Number(r.votes ?? 0),
    }))
    // The song asked for, by the artist asked for when one was named.
    .filter((v) => namesSong({ title: v.song }, titles) && (!artist || namesSong({ title: v.artist }, [artist]) || namesSong({ title: artist }, [v.artist])))
    .sort((a, b) => ugScore(b) - ugScore(a));
}

/** UG's chord markup as plain text: "[ch]Am[/ch]" becomes "Am", tab blocks become their lines. */
export function ugText(content: string): string {
  return content
    .replace(/\r/g, '')
    .replace(/\[ch\]([^[]*?)\[\/ch\]/g, '$1')
    .replace(/\[\/?tab\]/g, '');
}

/** One chord page: the sheet, and what the page says about capo, key and tuning. */
export async function ugSheet(url: string, o: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<UgSheet | null> {
  // Cached only for real lookups: a test's stubbed fetch never shares answers with another.
  if (o.fetchImpl) return ugSheetNow(url, o);
  return memo(`ug:${url}`, 6 * 3_600_000, () => ugSheetNow(url, o));
}

async function ugSheetNow(url: string, o: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}): Promise<UgSheet | null> {
  if (!/^https:\/\/tabs\.ultimate-guitar\.com\/tab\//.test(url)) return null;
  const html = await get(url, o.fetchImpl ?? fetch, o.timeoutMs ?? 8_000);
  const store = html ? (ugStore(html) as { store?: { page?: { data?: { tab?: Record<string, unknown>; tab_view?: { wiki_tab?: { content?: string }; strummings?: unknown; meta?: { capo?: number | null; tonality?: string | null; tuning?: { value?: string } | null } } } } } } | null) : null;
  const data = store?.store?.page?.data;
  const content = data?.tab_view?.wiki_tab?.content;
  if (!data?.tab || typeof content !== 'string' || !content.trim()) return null;
  const meta = data.tab_view?.meta ?? {};
  const capo = typeof meta.capo === 'number' && meta.capo > 0 && meta.capo < 12 ? meta.capo : undefined;
  const key = typeof meta.tonality === 'string' && /^[A-G][#b]?m?$/.test(meta.tonality) ? meta.tonality : typeof data.tab.tonality_name === 'string' && /^[A-G][#b]?m?$/.test(data.tab.tonality_name) ? data.tab.tonality_name : undefined;
  const tuning = typeof meta.tuning?.value === 'string' ? meta.tuning.value : undefined;
  // Capo and key go first, in words the sheet reader already understands.
  const head = [capo ? `Capo ${capo}` : 'No capo', key ? `Key: ${key}` : '', tuning && !/^E A D G B E$/.test(tuning) ? `Tuning: ${tuning}` : ''].filter(Boolean).join('\n');
  return {
    url,
    song: String(data.tab.song_name ?? ''),
    artist: String(data.tab.artist_name ?? ''),
    text: `${head}\n\n${ugText(content)}`,
    capo,
    key,
    tuning,
    rating: Number(data.tab.rating ?? 0),
    votes: Number(data.tab.votes ?? 0),
    strums: ugStrums(data.tab_view?.strummings),
  };
}
