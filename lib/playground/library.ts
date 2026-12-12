import { inflateRawSync } from 'node:zlib';

/**
 * The public-domain library: pieces from the Mutopia Project (mutopiaproject.org), typeset from
 * public-domain editions and published with a MIDI file under public domain, CC BY or CC BY-SA.
 * These helpers read its search listing and piece pages; the route in app/api/library fetches
 * them. Page text is data: only the fields below are kept, and only links on Mutopia's own file
 * area are followed.
 */

export const MUTOPIA = 'https://www.mutopiaproject.org';
/** Instruments the library filters by, as Mutopia names them. */
export const LIBRARY_INSTRUMENT: Record<string, string> = { piano: 'Piano', guitar: 'Guitar', violin: 'Violin', viola: 'Viola', cello: 'Cello', bass4: 'Double', bass5: 'Double', ukulele: 'Guitar' };

export interface LibraryPiece {
  id: number;
  title: string;
  composer: string;
  opus?: string;
  instrument: string;
  style?: string;
  licence: string;
  /** Several movements, packed in a zip. */
  movements: boolean;
}

export interface PieceInfo {
  id: number;
  title: string;
  composer: string;
  licence: string;
  maintainer?: string;
  /** Mutopia's MIDI link for the piece: one .mid, or a zip of movements. */
  midi: string;
}

const NAMED: Record<string, string> = { ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ccedil: 'ç', ntilde: 'ñ', acirc: 'â', ecirc: 'ê', ocirc: 'ô' };
const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

/** Only Mutopia's own file area, and only MIDI or a zip of MIDI movements. */
export function isLibraryFile(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'www.mutopiaproject.org' && u.pathname.startsWith('/ftp/') && /(\.midi?|-mids\.zip)$/i.test(u.pathname) && !u.pathname.includes('..');
  } catch {
    return false;
  }
}

/* Only MIDI: a piece page also links its LilyPond sources (…-lys.zip) and PDFs. */

/** The pieces in a Mutopia search listing (make-table.cgi), and whether there are more. */
export function readListing(html: string): { pieces: LibraryPiece[]; more: boolean } {
  const pieces: LibraryPiece[] = [];
  for (const table of html.split(/<table[^>]*result-table[^>]*>/i).slice(1)) {
    const body = table.split(/<\/table>/i)[0];
    const cells = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    const id = Number(/piece-info\.cgi\?id=(\d+)/.exec(body)?.[1]);
    const midi = /href="([^"]+?(?:\.mid|-mids\.zip))"/i.exec(body)?.[1];
    if (!Number.isInteger(id) || !midi || cells.length < 8) continue;
    const text = cells.map(decode);
    pieces.push({
      id,
      title: text[0].slice(0, 120),
      composer: text[1].replace(/^by\s+/i, '').slice(0, 80),
      opus: text[2] || undefined,
      instrument: text[4].replace(/^for\s+/i, '').slice(0, 80),
      style: text[6] || undefined,
      licence: (text.find((c) => /public domain|creative commons|cc[ -]by/i.test(c)) ?? 'See the piece page').slice(0, 60),
      movements: /\.zip$/i.test(midi),
    });
  }
  return { pieces, more: /startat=\d+[^"]*"[^>]*>\s*Next/i.test(html) };
}

/** A piece's page (piece-info.cgi): title, composer, licence, maintainer and its MIDI link. */
export function readPieceInfo(html: string, id: number): PieceInfo | null {
  const title = decode(/<h2>([\s\S]*?)<\/h2>/i.exec(html)?.[1] ?? '');
  const composer = decode(/<h4>([\s\S]*?)<\/h4>/i.exec(html)?.[1] ?? '').replace(/^by\s+/i, '');
  const licence = decode(/<b>Copyright:<\/b>\s*([\s\S]*?)<\/td>/i.exec(html)?.[1] ?? '');
  const maintainer = decode(/<b>Maintainer:<\/b>([\s\S]*?)<\/td>/i.exec(html)?.[1] ?? '') || undefined;
  const midi = [...html.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]).find((h) => isLibraryFile(h));
  if (!title || !midi) return null;
  return { id, title: title.slice(0, 120), composer: composer.slice(0, 80), licence: licence.slice(0, 60) || 'See the piece page', maintainer: maintainer?.slice(0, 80), midi };
}

/**
 * The MIDI files in a zip of movements, in order. Reads the central directory; stored and
 * deflated entries only, each at most 2 MB, at most 40 of them.
 */
export function readZip(bytes: Uint8Array): Array<{ name: string; data: Uint8Array }> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out: Array<{ name: string; data: Uint8Array }> = [];
  for (let k = 0; k < count && p + 46 <= bytes.length && out.length < 40; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extra = v.getUint16(p + 30, true);
    const comment = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!/\.midi?$/i.test(name) || usize > 2_000_000 || local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    try {
      const data = method === 0 ? raw : method === 8 ? new Uint8Array(inflateRawSync(raw, { maxOutputLength: 2_000_000 })) : null;
      if (data) out.push({ name: name.split('/').pop()!, data });
    } catch {
      /* a damaged entry is left out */
    }
  }
  // Mutopia names a suite's first movement after the suite and the rest -1, -2 … (bwv1008.mid is
  // the Prelude, bwv1008-1.mid the Allemande): a name that starts the others comes first.
  const stem = (n: string) => n.replace(/\.midi?$/i, '').toLowerCase();
  return out.sort((a, b) => {
    const x = stem(a.name);
    const y = stem(b.name);
    if (x !== y && y.startsWith(x)) return -1;
    if (x !== y && x.startsWith(y)) return 1;
    return a.name.localeCompare(b.name, 'en', { numeric: true });
  });
}
