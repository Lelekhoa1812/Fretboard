import { ipAddress } from '@vercel/functions';
import { allowShared } from '@/lib/server/rate-limit';
import { SEARCH_INSTRUMENTS, cleanQuery, loadLibraryPiece, searchLibrary } from '@/lib/playground/library-server';

/**
 * The public-domain library, read from the Mutopia Project for the Playground.
 *
 * GET ?q=&instrument=&start=  searches (instrument is Mutopia's name: Piano, Guitar, Violin…)
 * GET ?id=931                 one piece: its licence, maintainer and MIDI files (base64)
 *
 * Only a search phrase or a numeric piece id comes from the browser (see library-server).
 */
export async function GET(req: Request) {
  const ip = ipAddress(req) ?? req.headers.get('x-real-ip') ?? 'local';
  if (!(await allowShared(`library:${ip}`))) return Response.json({ error: 'Too many requests. Wait a minute and try again.' }, { status: 429, headers: { 'Retry-After': '60' } });
  const u = new URL(req.url);
  const id = u.searchParams.get('id');
  try {
    if (id !== null) {
      if (!/^\d{1,6}$/.test(id)) return Response.json({ error: 'Bad piece id' }, { status: 400 });
      const piece = await loadLibraryPiece(Number(id));
      if (!piece) return Response.json({ error: 'That piece could not be loaded from the library.' }, { status: 502 });
      return Response.json(piece, { headers: { 'cache-control': 'public, max-age=86400, s-maxage=604800' } });
    }
    const q = cleanQuery(u.searchParams.get('q') ?? '');
    const instrument = u.searchParams.get('instrument') ?? '';
    const start = Math.max(0, Math.min(2000, Number(u.searchParams.get('start')) || 0));
    if (!SEARCH_INSTRUMENTS.has(instrument)) return Response.json({ error: 'Unknown instrument' }, { status: 400 });
    if (!q && !instrument) return Response.json({ error: 'Search for something, or pick an instrument' }, { status: 400 });
    const found = await searchLibrary(q, instrument, start);
    if (!found) return Response.json({ error: 'The library did not answer. Try again in a moment.' }, { status: 502 });
    return Response.json({ pieces: found.pieces, more: found.more, start }, { headers: { 'cache-control': 'public, max-age=3600, s-maxage=21600' } });
  } catch (err) {
    const timeout = (err as Error)?.name === 'TimeoutError';
    return Response.json({ error: timeout ? 'The library took too long to answer.' : 'The library could not be reached.' }, { status: timeout ? 504 : 502 });
  }
}
