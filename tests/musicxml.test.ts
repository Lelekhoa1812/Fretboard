import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { playOrder, readMusicXml, readMusicXmlFile } from '@/lib/playground/musicxml';
import { parseXml } from '@/lib/playground/xml';
import { isScore } from '@/lib/playground/score';

const note = (step: string, octave: number, dur = 1, extra = '') => `<note>${extra}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration></note>`;
const score = (parts: string, list = '<score-part id="P1"><part-name>Violin</part-name></score-part>') =>
  `<?xml version="1.0"?><!DOCTYPE score-partwise PUBLIC "x" "y"><score-partwise><work><work-title>Air &amp; Dance</work-title></work><identification><creator type="composer">A. Writer</creator></identification><part-list>${list}</part-list>${parts}</score-partwise>`;
const attrs = '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
const ok = (xml: string) => {
  const r = readMusicXml(xml);
  if ('error' in r) throw new Error(r.error);
  return r;
};

describe('MusicXML import', () => {
  it('reads title, composer, tempo, meter, chords and the instrument', () => {
    const r = ok(score(`<part id="P1"><measure>${attrs}<direction><sound tempo="72"/></direction>${note('C', 4)}${note('E', 4, 1, '<chord/>')}<note><rest/><duration>1</duration></note>${note('G', 4, 2)}</measure></part>`));
    expect(r.score).toMatchObject({ title: 'Air & Dance', bpm: 72, meter: [4, 4], info: { composer: 'A. Writer' } });
    expect(r.score.tracks[0]).toMatchObject({ name: 'Violin', instrument: 'violin' });
    expect(r.score.notes.map((n) => [n.midi, n.start, n.dur])).toEqual([[64, 0, 1], [60, 0, 1], [67, 2, 2]]);
    expect(isScore(r.score)).toBe(true);
  });
  it('joins tied notes and puts a pickup against its bar line', () => {
    const tie = (type: string) => `<tie type="${type}"/>`;
    const r = ok(score(`<part id="P1"><measure>${attrs}${note('D', 4)}</measure><measure>${note('C', 4, 4, tie('start'))}</measure><measure>${note('C', 4, 2, tie('stop'))}</measure></part>`));
    expect(r.score.notes.map((n) => [n.midi, n.start, n.dur])).toEqual([[62, 3, 1], [60, 4, 6]]);
  });
  it('splits a two-stave piano part into hands', () => {
    const list = '<score-part id="P1"><part-name>Piano</part-name></score-part>';
    const r = ok(score(`<part id="P1"><measure>${attrs}<note><pitch><step>C</step><octave>5</octave></pitch><duration>4</duration><staff>1</staff></note><backup><duration>4</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><staff>2</staff></note></measure></part>`, list));
    expect(r.score.tracks.map((t) => t.name)).toEqual(['Right hand', 'Left hand']);
    expect(r.score.notes.map((n) => [n.midi, n.start, n.track])).toEqual([[72, 0, 0], [48, 0, 1]]);
  });
  it('takes repeats with first and second endings', () => {
    const bar = (o: Partial<{ forward: boolean; backward: boolean; ending: number[] }>) => ({ forward: false, backward: false, times: 2, ending: null, ...o });
    expect(playOrder([bar({}), bar({ forward: true }), bar({ backward: true, ending: [1] }), bar({ ending: [2] }), bar({})])).toEqual([0, 1, 2, 1, 3, 4]);
    expect(playOrder([bar({}), bar({ backward: true })])).toEqual([0, 1, 0, 1]);
  });
  it('says plainly what it cannot read', () => {
    expect(readMusicXml('<html></html>')).toEqual({ error: 'That is not a MusicXML score.' });
    expect(readMusicXml('<score-partwise><part>')).toHaveProperty('error');
    expect(readMusicXml(score('<part id="P1"><measure/></part>'))).toEqual({ error: 'That file has no notes to play.' });
    expect(parseXml('<a>'.repeat(100) + '</a>'.repeat(100))).toBeNull();
  });
  it('opens a compressed .mxl', async () => {
    const files = [
      ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="s.musicxml"/></rootfiles></container>'],
      ['s.musicxml', score(`<part id="P1"><measure>${attrs}${note('A', 4, 4)}</measure></part>`)],
    ];
    const local: Buffer[] = [];
    const central: Buffer[] = [];
    let at = 0;
    for (const [name, text] of files) {
      const data = deflateRawSync(Buffer.from(text));
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0);
      head.writeUInt16LE(8, 8);
      head.writeUInt32LE(data.length, 18);
      head.writeUInt16LE(name.length, 26);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0);
      entry.writeUInt16LE(8, 10);
      entry.writeUInt32LE(data.length, 20);
      entry.writeUInt16LE(name.length, 28);
      entry.writeUInt32LE(at, 42);
      local.push(head, Buffer.from(name), data);
      central.push(entry, Buffer.from(name));
      at += 30 + name.length + data.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(at, 16);
    const r = await readMusicXmlFile(new Uint8Array(Buffer.concat([...local, ...central, end])));
    expect('score' in r && r.score.notes).toMatchObject([{ midi: 69, dur: 4 }]);
    expect(await readMusicXmlFile(new Uint8Array([0x50, 0x4b, 3, 4]))).toHaveProperty('error');
  });
});
