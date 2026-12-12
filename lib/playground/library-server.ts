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

/** One page (ten pieces) of a search, or null when the library did not answer. */
export async function searchLibrary(q: string, instrument: string, start = 0): Promise<{ pieces: LibraryPiece[]; more: boolean } | null> {
  const params = new URLSearchParams({ searchingfor: cleanQuery(q), Instrument: SEARCH_INSTRUMENTS.has(instrument) ? instrument : '', startat: String(Math.max(0, Math.min(2000, start))) });
  return memo(`lib:search:${params}`, 6 * 3_600_000, async () => {
    const html = await get(`${MUTOPIA}/cgibin/make-table.cgi?${params}`, 'text');
    return typeof html === 'string' ? readListing(html) : null;
  });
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
