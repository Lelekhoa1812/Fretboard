import { memo } from '@/lib/net/memo';
import { MUTOPIA, isLibraryFile, readListing, readPieceInfo, readZip, type LibraryPiece, type PieceInfo } from './library';

/**
 * Reading the Mutopia Project on the server, for the library route and the coach's search. Only
 * a search phrase or a numeric piece id comes in: every address fetched is built here or read
 * from Mutopia's own piece page, and must be in its file area.
 */
const UA = 'Fretboard/1.0 (music practice app; reads public-domain MIDI)';
const MAX_FILE = 2_500_000;
/** Instrument names Mutopia's search accepts ('' for any). */
export const SEARCH_INSTRUMENTS = new Set(['', 'Piano', 'Guitar', 'Violin', 'Viola', 'Cello', 'Double', 'Harp', 'Flute', 'Organ', 'Harpsichord']);

async function get(url: string, kind: 'text' | 'bytes'): Promise<string | Uint8Array | null> {
  const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  if (Number(res.headers.get('content-length') ?? 0) > MAX_FILE) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_FILE) return null;
  return kind === 'text' ? new TextDecoder().decode(buf) : buf;
}

/** A search as Mutopia matches it: plain letters only ("Fur Elise" finds "Für Elise"; "Für" finds nothing). */
export function cleanQuery(q: string): string {
  return q
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/[^\p{L}\p{N} '.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

/**
 * Words that a title in the library does not contain, so that a search with them matches nothing
 * (Mutopia needs every word to match: "Caprice No. 24" finds nothing, "Caprice 24" finds the set).
 */
const FILLER = new Set(['no', 'nr', 'the', 'a', 'an', 'of', 'in', 'for', 'and']);

/** The same search without filler words, or the search itself when dropping them leaves fewer than two words. */
export function looseQuery(q: string): string {
  const words = q.split(' ');
  const kept = words.filter((w) => !FILLER.has(w.replace(/\.$/, '').toLowerCase()));
  return kept.length >= 2 && kept.length < words.length ? kept.join(' ') : q;
}

/** Instrument words a title does not contain ("Chaconne" is listed under "Violine", not "Violin"). */
const INSTRUMENT_WORDS = new Set(['violin', 'viola', 'cello', 'piano', 'guitar', 'bass', 'ukulele', 'organ', 'harp', 'flute', 'harpsichord']);

/**
 * When the words of a search match no title, the composer (the first word, as the tool asks for it)
 * with one other word at a time: "Bach Chaconne Partita 2" falls back to "Bach Chaconne". At most three.
 */
export function pairQueries(q: string): string[] {
  const words = looseQuery(cleanQuery(q)).split(' ').filter((w) => w && !/^\d+$/.test(w) && !INSTRUMENT_WORDS.has(w.toLowerCase()));
  if (words.length < 2) return [];
  const [first, ...rest] = words;
  return [...new Set(rest.sort((a, b) => b.length - a.length).slice(0, 3).map((w) => `${first} ${w}`))];
}

export interface LibraryPage {
  pieces: LibraryPiece[];
  more: boolean;
  /** True when the words of the search matched no title, and the pieces came from a looser search. */
  loose?: boolean;
}

async function searchPage(q: string, instrument: string, start: number): Promise<LibraryPage | null> {
  const params = new URLSearchParams({ searchingfor: cleanQuery(q), Instrument: SEARCH_INSTRUMENTS.has(instrument) ? instrument : '', startat: String(Math.max(0, Math.min(2000, start))) });
  return memo(`lib:search:${params}`, 6 * 3_600_000, async () => {
    const html = await get(`${MUTOPIA}/cgibin/make-table.cgi?${params}`, 'text');
    return typeof html === 'string' ? readListing(html) : null;
  });
}

/**
 * One page (ten pieces) of a search, or null when the library did not answer. A first page with
 * nothing in it is searched again without filler words, and then with the composer and one other word
 * at a time, so "Caprice No. 24" still finds "Caprices: 24" and "Bach Chaconne Partita 2" finds the Chaconne.
 */
export async function searchLibrary(q: string, instrument: string, start = 0): Promise<LibraryPage | null> {
  const page = await searchPage(q, instrument, start);
  if (!page || page.pieces.length || start !== 0) return page;
  const tried = new Set([cleanQuery(q)]);
  // Each candidate is tried for the instrument first, then for any instrument (Mutopia lists the Chaconne
  // under "Violine", so a Violin search can miss it), before a weaker candidate is accepted.
  for (const alt of [looseQuery(cleanQuery(q)), ...pairQueries(q)]) {
    if (tried.has(alt)) continue;
    tried.add(alt);
    for (const inst of instrument ? [instrument, ''] : ['']) {
      const found = await searchPage(alt, inst, 0);
      if (found?.pieces.length) return { ...found, loose: true };
    }
  }
  return page;
}

export interface LoadedPiece extends PieceInfo {
  /** The piece's page on Mutopia, for the credit the licence asks for. */
  url: string;
  /** Its MIDI files in order (one, or a suite's movements), base64. */
  files: Array<{ name: string; data: string }>;
}

/** A piece's licence, maintainer and MIDI files, or null when it cannot be read. */
export async function loadLibraryPiece(id: number): Promise<LoadedPiece | null> {
  if (!Number.isInteger(id) || id < 1 || id > 999_999) return null;
  return memo(`lib:piece:${id}`, 24 * 3_600_000, async () => {
    const html = await get(`${MUTOPIA}/cgibin/piece-info.cgi?id=${id}`, 'text');
    const info = typeof html === 'string' ? readPieceInfo(html, id) : null;
    if (!info || !isLibraryFile(info.midi)) return null;
    const data = await get(info.midi, 'bytes');
    if (!(data instanceof Uint8Array)) return null;
    const files = /\.zip$/i.test(info.midi) ? readZip(data) : [{ name: info.midi.split('/').pop()!, data }];
    if (!files.length) return null;
    return { ...info, url: `${MUTOPIA}/cgibin/piece-info.cgi?id=${id}`, files: files.map((f) => ({ name: f.name, data: Buffer.from(f.data).toString('base64') })) };
  });
}
