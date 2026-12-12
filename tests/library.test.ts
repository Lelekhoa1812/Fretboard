import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { isLibraryFile, readListing, readPieceInfo, readZip } from '@/lib/playground/library';

const row = (id: number, title: string, midi: string, licence = 'Public Domain') => `
<table class="table-bordered result-table">
<tr><td>${title}</td><td>by L. V. Beethoven (1770&ndash;1827)</td><td>WoO 59</td><td>&nbsp;</td></tr>
<tr><td>for Piano</td><td>1810</td><td>Classical</td><td></td></tr>
<tr><td>Breitkopf &amp; H&auml;rtel, 1888</td><td><a href="../legal.html#publicdomain">${licence}</a></td><td><a href="piece-info.cgi?id=${id}">More Information</a></td><td>2015/08/18</td></tr>
<tr><td>Download: <a href="https://www.mutopiaproject.org/ftp/X/x.ly">.ly file</a></td><td><a href="${midi}">.mid file</a></td></tr>
</table>`;

describe('the public-domain library', () => {
  it('reads a search listing: title, composer, licence, id, and movements', () => {
    const html = `<html>${row(931, 'F&uuml;r Elise', 'https://www.mutopiaproject.org/ftp/B/fe.mid')}${row(77, 'Sonata', 'https://www.mutopiaproject.org/ftp/B/s-mids.zip', 'Creative Commons Attribution 4.0')}<a href="make-table.cgi?startat=10&searchingfor=x">Next 10</a></html>`;
    const r = readListing(html);
    expect(r.more).toBe(true);
    expect(r.pieces).toEqual([
      expect.objectContaining({ id: 931, title: 'Für Elise', composer: 'L. V. Beethoven (1770–1827)', instrument: 'Piano', licence: 'Public Domain', movements: false }),
      expect.objectContaining({ id: 77, licence: 'Creative Commons Attribution 4.0', movements: true }),
    ]);
  });

  it('reads a piece page and only follows MIDI links in Mutopia\'s file area', () => {
    const page = `<h2>F&uuml;r Elise</h2><h4>by L. V. Beethoven</h4>
      <td><b>Copyright:</b> <a href="../legal.html#publicdomain">Public Domain</a></td>
      <a href="https://evil.example/ftp/x.mid">MIDI</a><a href="https://www.mutopiaproject.org/ftp/B/fe.mid">MIDI file</a>
      <td><b>Maintainer:</b> Stelios Samelis</td>`;
    expect(readPieceInfo(page, 931)).toEqual({ id: 931, title: 'Für Elise', composer: 'L. V. Beethoven', licence: 'Public Domain', maintainer: 'Stelios Samelis', midi: 'https://www.mutopiaproject.org/ftp/B/fe.mid' });
    expect(isLibraryFile('https://www.mutopiaproject.org/ftp/a/b.mid')).toBe(true);
    expect(isLibraryFile('http://www.mutopiaproject.org/ftp/a/b.mid')).toBe(false);
    expect(isLibraryFile('https://www.mutopiaproject.org/cgibin/x.mid')).toBe(false);
    expect(isLibraryFile('https://mutopiaproject.org.evil.example/ftp/a.mid')).toBe(false);
    expect(isLibraryFile('https://www.mutopiaproject.org/ftp/a/b.pdf')).toBe(false);
    expect(isLibraryFile('https://www.mutopiaproject.org/ftp/a/b-lys.zip')).toBe(false);
    expect(isLibraryFile('https://www.mutopiaproject.org/ftp/a/b-mids.zip')).toBe(true);
    // A suite's page lists its LilyPond sources before its MIDI files: the MIDI is the one taken.
    const suite = '<h2>Cello Suite II</h2><h4>by J. S. Bach</h4><b>Copyright:</b> <a href="../legal.html#ccasa">Creative Commons Attribution-ShareAlike 3.0</a><br><b>Maintainer:</b> Hajo Dezelski<br>' +
      '<a href="https://www.mutopiaproject.org/ftp/BachJS/BWV1008/bwv1008/bwv1008-lys.zip">.ly files</a> <a href="https://www.mutopiaproject.org/ftp/BachJS/BWV1008/bwv1008/bwv1008-mids.zip">MIDI files</a>';
    expect(readPieceInfo(suite, 1487)?.midi).toBe('https://www.mutopiaproject.org/ftp/BachJS/BWV1008/bwv1008/bwv1008-mids.zip');
  });

  it('reads the MIDI movements out of a zip, in order', () => {
    // A zip with three deflated .mid entries and a readme, built by hand.
    const entries = [
      { name: 'sonata/mov-2.mid', data: new TextEncoder().encode('MThd-two') },
      { name: 'sonata/mov-10.mid', data: new TextEncoder().encode('MThd-ten') },
      { name: 'sonata/mov.mid', data: new TextEncoder().encode('MThd-first') },
      { name: 'README.txt', data: new TextEncoder().encode('hello') },
    ];
    const parts: number[] = [];
    const central: number[] = [];
    const u16 = (v: number) => [v & 255, (v >> 8) & 255];
    const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
    for (const e of entries) {
      const comp = [...deflateRawSync(e.data)];
      const name = [...new TextEncoder().encode(e.name)];
      const offset = parts.length;
      parts.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(comp.length), ...u32(e.data.length), ...u16(name.length), ...u16(0), ...name, ...comp);
      central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(8), ...u16(0), ...u16(0), ...u32(0), ...u32(comp.length), ...u32(e.data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name);
    }
    const zip = new Uint8Array([...parts, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(central.length), ...u32(parts.length), ...u16(0)]);
    const files = readZip(zip);
    // The file named after the piece is its first movement; the numbered ones follow in order.
    expect(files.map((f) => f.name)).toEqual(['mov.mid', 'mov-2.mid', 'mov-10.mid']);
    expect(new TextDecoder().decode(files[2].data)).toBe('MThd-ten');
    expect(readZip(new Uint8Array(100))).toEqual([]);
  });
});
