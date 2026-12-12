import { ipAddress } from '@vercel/functions';
import { allow } from '@/lib/server/rate-limit';
import { memo } from '@/lib/net/memo';
import { MUTOPIA, isLibraryFile, readListing, readPieceInfo, readZip, type LibraryPiece } from '@/lib/playground/library';

/**
 * The public-domain library, read from the Mutopia Project for the Playground.
 *
 * GET ?q=&instrument=&start=  searches (instrument is Mutopia's name: Piano, Guitar, Violin…)
 * GET ?id=931                 one piece: its licence, maintainer and MIDI files (base64)
 *
 * Only a search phrase or a numeric piece id comes from the browser: every address fetched is
 * built here or read from Mutopia's own piece page, and must be in Mutopia's file area.
 */
const UA = 'Fretboard/1.0 (music practice app; reads public-domain MIDI)';
const INSTRUMENTS = new Set(['', 'Piano', 'Guitar', 'Violin', 'Viola', 'Cello', 'Double', 'Harp', 'Flute', 'Organ', 'Harpsichord']);
const MAX_FILE = 2_500_000;

async function get(url: string, kind: 'text' | 'bytes'): Promise<string | Uint8Array | null> {
  const res = await fetch(url, { headers: { 'user-agent': UA }, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  if (Number(res.headers.get('content-length') ?? 0) > MAX_FILE) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > MAX_FILE) return null;
  return kind === 'text' ? new TextDecoder().decode(buf) : buf;
}

export async function GET(req: Request) {
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!allow(`library:${ip}`)) return Response.json({ error: 'Too many requests. Wait a minute and try again.' }, { status: 429, headers: { 'Retry-After': '60' } });
  const u = new URL(req.url);
  const id = u.searchParams.get('id');
  try {
    if (id !== null) {
      if (!/^\d{1,6}$/.test(id)) return Response.json({ error: 'Bad piece id' }, { status: 400 });
      const piece = await memo(`lib:piece:${id}`, 24 * 3_600_000, async () => {
        const html = await get(`${MUTOPIA}/cgibin/piece-info.cgi?id=${id}`, 'text');
        const info = typeof html === 'string' ? readPieceInfo(html, Number(id)) : null;
        if (!info || !isLibraryFile(info.midi)) return null;
        const data = await get(info.midi, 'bytes');
        if (!(data instanceof Uint8Array)) return null;
        const files = /\.zip$/i.test(info.midi) ? readZip(data) : [{ name: info.midi.split('/').pop()!, data }];
        if (!files.length) return null;
        return { ...info, url: `${MUTOPIA}/cgibin/piece-info.cgi?id=${id}`, files: files.map((f) => ({ name: f.name, data: Buffer.from(f.data).toString('base64') })) };
      });
      if (!piece) return Response.json({ error: 'That piece could not be loaded from the library.' }, { status: 502 });
      return Response.json(piece, { headers: { 'cache-control': 'public, max-age=86400, s-maxage=604800' } });
    }
    // Mutopia matches plain letters only ("Fur Elise" finds "Für Elise"; "Für" finds nothing).
    const q = (u.searchParams.get('q') ?? '')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/ß/g, 'ss')
      .replace(/[^\p{L}\p{N} '.-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    const instrument = u.searchParams.get('instrument') ?? '';
    const start = Math.max(0, Math.min(2000, Number(u.searchParams.get('start')) || 0));
    if (!INSTRUMENTS.has(instrument)) return Response.json({ error: 'Unknown instrument' }, { status: 400 });
    if (!q && !instrument) return Response.json({ error: 'Search for something, or pick an instrument' }, { status: 400 });
    const params = new URLSearchParams({ searchingfor: q, Instrument: instrument, startat: String(start) });
    const found = await memo(`lib:search:${params}`, 6 * 3_600_000, async () => {
      const html = await get(`${MUTOPIA}/cgibin/make-table.cgi?${params}`, 'text');
      return typeof html === 'string' ? readListing(html) : null;
    });
    if (!found) return Response.json({ error: 'The library did not answer. Try again in a moment.' }, { status: 502 });
    const pieces: LibraryPiece[] = found.pieces;
    return Response.json({ pieces, more: found.more, start }, { headers: { 'cache-control': 'public, max-age=3600, s-maxage=21600' } });
  } catch (err) {
    const timeout = (err as Error)?.name === 'TimeoutError';
    return Response.json({ error: timeout ? 'The library took too long to answer.' : 'The library could not be reached.' }, { status: timeout ? 504 : 502 });
  }
}
