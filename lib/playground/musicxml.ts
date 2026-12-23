/**
 * Reads MusicXML, the format notation programs export, into a Playground score. Plain files
 * (.musicxml, .xml) and compressed ones (.mxl) are both read, on the device.
 */

import { gmSound, MIDI_LIMITS, type MidiRead } from './midi';
import type { PNote, Score, Track } from './score';
import { child, children, parseXml, textAt, type XmlNode } from './xml';

export const MUSICXML_BYTES = 8_000_000;
type Failed = { error: string };

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** A part named for its instrument, when the file says no more. */
const BY_NAME: [RegExp, number][] = [
  [/viola/i, 41],
  [/violin/i, 40],
  [/cello/i, 42],
  [/bass/i, 33],
  [/guitar/i, 24],
];

/** One measure of one part: its notes, timed in quarter notes from its own start. */
interface Bar {
  notes: { midi: number; at: number; dur: number; staff: number; tieIn: boolean; tieOut: boolean }[];
  length: number;
  forward: boolean;
  backward: boolean;
  times: number;
  /** The endings ("first time", "second time") this measure belongs to. */
  ending: number[] | null;
}

interface Read {
  bars: Bar[];
  tempo: number | null;
  meter: [number, number] | null;
  changes: { tempo: boolean; meter: boolean };
  jumps: boolean;
}

function readPart(part: XmlNode): Read {
  const out: Read = { bars: [], tempo: null, meter: null, changes: { tempo: false, meter: false }, jumps: false };
  let divisions = 1;
  let shift = 0;
  let ending: number[] | null = null;
  const tempo = (v: number) => {
    if (!(v > 0)) return;
    if (out.tempo === null) out.tempo = v;
    else if (Math.abs(out.tempo - v) > 0.5) out.changes.tempo = true;
  };
  for (const measure of children(part, 'measure')) {
    const bar: Bar = { notes: [], length: 0, forward: false, backward: false, times: 2, ending: null };
    let at = 0;
    let onset = 0; // where the last note began, for the notes of its chord
    let closes = false;
    const move = (to: number) => {
      at = Math.max(0, to);
      bar.length = Math.max(bar.length, at);
    };
    const sound = (s: XmlNode | undefined) => {
      if (!s) return;
      tempo(Number(s.attrs.tempo));
      if (s.attrs.dacapo || s.attrs.dalsegno) out.jumps = true;
    };
    for (const el of measure.children) {
      const beats = Number(textAt(el, 'duration')) / divisions || 0;
      if (el.name === 'attributes') {
        divisions = Number(textAt(el, 'divisions')) || divisions;
        const time = child(el, 'time');
        const top = textAt(time, 'beats').split('+').reduce((a, b) => a + Number(b), 0);
        const unit = Number(textAt(time, 'beat-type'));
        if (top > 0 && top <= 32 && [2, 4, 8, 16].includes(unit)) {
          if (!out.meter) out.meter = [top, unit];
          else if (out.meter[0] !== top || out.meter[1] !== unit) out.changes.meter = true;
        }
        const transpose = child(el, 'transpose');
        if (transpose) shift = (Number(textAt(transpose, 'chromatic')) || 0) + 12 * (Number(textAt(transpose, 'octave-change')) || 0);
      } else if (el.name === 'backup') move(at - beats);
      else if (el.name === 'forward') move(at + beats);
      else if (el.name === 'sound') sound(el);
      else if (el.name === 'direction') {
        sound(child(el, 'sound'));
        const mark = child(child(el, 'direction-type'), 'metronome');
        const unit = { half: 2, quarter: 1, eighth: 0.5 }[textAt(mark, 'beat-unit')];
        if (unit && !child(el, 'sound')?.attrs.tempo) tempo(Number(textAt(mark, 'per-minute')) * unit * (child(mark, 'beat-unit-dot') ? 1.5 : 1));
      } else if (el.name === 'barline') {
        const repeat = child(el, 'repeat');
        if (repeat?.attrs.direction === 'forward') bar.forward = true;
        if (repeat?.attrs.direction === 'backward') {
          bar.backward = true;
          bar.times = Math.min(8, Number(repeat.attrs.times) || 2);
        }
        const e = child(el, 'ending');
        if (e?.attrs.type === 'start') ending = (e.attrs.number ?? '1').split(/[,\s]+/).map(Number).filter(Boolean);
        else if (e) closes = true;
      } else if (el.name === 'note') {
        // Ornaments, cue notes and percussion are not notes to practise here.
        if (child(el, 'grace')) continue;
        const chord = !!child(el, 'chord');
        const start = chord ? onset : at;
        if (!chord) {
          onset = at;
          move(at + beats);
        }
        const pitch = child(el, 'pitch');
        if (!pitch || child(el, 'cue') || !(beats > 0)) continue;
        const midi = (Number(textAt(pitch, 'octave')) + 1) * 12 + STEP[textAt(pitch, 'step')] + Math.round(Number(textAt(pitch, 'alter')) || 0) + shift;
        if (!(midi >= 0 && midi <= 127)) continue;
        const ties = children(el, 'tie').map((t) => t.attrs.type);
        bar.notes.push({ midi, at: start, dur: beats, staff: Number(textAt(el, 'staff')) || 1, tieIn: ties.includes('stop'), tieOut: ties.includes('start') });
      }
    }
    bar.ending = ending;
    if (closes) ending = null;
    out.bars.push(bar);
  }
  return out;
}

/** The measures in the order they are played: repeats taken, with their first and second endings. */
export function playOrder(bars: { forward: boolean; backward: boolean; times: number; ending: number[] | null }[]): number[] {
  const order: number[] = [];
  let from = 0;
  let pass = 1;
  for (let i = 0; i < bars.length && order.length < 4000; i++) {
    const b = bars[i];
    if (b.forward && i !== from) {
      from = i;
      pass = 1;
    }
    if (b.ending && !b.ending.includes(pass)) continue;
    order.push(i);
    if (b.backward) {
      if (pass < b.times) {
        pass++;
        i = from - 1;
        continue;
      }
      from = i + 1;
      pass = 1;
    }
  }
  return order;
}

export function readMusicXml(source: string, title = 'Imported piece'): MidiRead | Failed {
  const root = parseXml(source);
  if (!root) return { error: 'That file is damaged, or is not MusicXML.' };
  if (root.name === 'score-timewise') return { error: 'This MusicXML file is laid out "timewise"; export it again in the usual "partwise" layout.' };
  if (root.name !== 'score-partwise') return { error: 'That is not a MusicXML score.' };

  const listed = new Map(children(child(root, 'part-list'), 'score-part').map((p) => [p.attrs.id, p]));
  const parts = children(root, 'part').slice(0, MIDI_LIMITS.tracks);
  const read = parts.map(readPart);
  if (!read.length) return { error: 'No parts were found in that file.' };

  // Parts are played in step: the first part's repeats, and each measure as long as its longest.
  const count = Math.max(...read.map((r) => r.bars.length));
  const lengths = Array.from({ length: count }, (_, i) => Math.max(0, ...read.map((r) => r.bars[i]?.length ?? 0)));
  const order = playOrder(Array.from({ length: count }, (_, i) => read[0].bars[i] ?? { forward: false, backward: false, times: 2, ending: null }));
  const meter = read.find((r) => r.meter)?.meter ?? [4, 4];
  const full = (meter[0] * 4) / meter[1];
  // A pickup is pushed up against its bar line, so the bars that follow count from one.
  const first = lengths[order[0]] ?? full;
  const pickup = first > 0 && first < full - 1e-6 ? full - first : 0;

  const round = (beats: number) => Math.round(beats * 480) / 480;
  const tracks: Track[] = [];
  const notes: PNote[] = [];
  let total = 0;
  for (let p = 0; p < read.length; p++) {
    const info = listed.get(parts[p].attrs.id);
    const name = textAt(info, 'part-name').replace(/\s+/g, ' ');
    const program = Number(textAt(info, 'midi-instrument', 'midi-program'));
    const sound = gmSound(program ? program - 1 : BY_NAME.find(([re]) => re.test(name))?.[1] ?? 0);
    const staves = [...new Set(read[p].bars.flatMap((b) => b.notes.map((n) => n.staff)))].sort((a, b) => a - b);
    for (const staff of staves) {
      if (tracks.length >= MIDI_LIMITS.tracks) break;
      const hands = sound.instrument === 'piano' && staves.length === 2;
      const label = hands ? (staff === staves[0] ? 'Right hand' : 'Left hand') : name || sound.name;
      const track = tracks.length;
      tracks.push({ id: track, name: (staves.length > 1 && !hands ? `${label} ${staff}` : label).slice(0, 30), voice: sound.voice, instrument: sound.instrument, tuning: 'standard' });
      /** Notes still being held into the next by a tie, by pitch. */
      const held = new Map<number, PNote>();
      let start = pickup;
      for (const i of order) {
        for (const n of read[p].bars[i]?.notes ?? []) {
          if (n.staff !== staff) continue;
          const at = round(start + n.at);
          const before = n.tieIn ? held.get(n.midi) : undefined;
          let note: PNote;
          if (before && Math.abs(before.start + before.dur - at) < 0.02) {
            before.dur = round(at + n.dur - before.start);
            note = before;
          } else {
            note = { midi: n.midi, start: at, dur: Math.max(1 / 32, round(n.dur)), track };
            notes.push(note);
            if (++total > MIDI_LIMITS.notes) return { error: `That piece has more than ${MIDI_LIMITS.notes.toLocaleString('en-AU')} notes, too many to practise here.` };
          }
          if (n.tieOut) held.set(n.midi, note);
          else held.delete(n.midi);
        }
        start += lengths[i];
      }
    }
  }
  if (!notes.length) return { error: 'That file has no notes to play.' };

  const said: string[] = [];
  if (read.some((r) => r.changes.tempo)) said.push('The tempo changes during the piece; it plays at its opening tempo.');
  if (read.some((r) => r.changes.meter)) said.push('The time signature changes during the piece; bar numbers follow the first one.');
  if (read.some((r) => r.jumps)) said.push('Jumps such as D.C. and D.S. are not followed.');
  notes.sort((a, b) => a.start - b.start || a.track - b.track || b.midi - a.midi);
  const strings = tracks.map((t) => t.instrument).filter((i) => i !== 'piano');
  const composer = children(child(root, 'identification'), 'creator').find((c) => c.attrs.type === 'composer')?.text.trim();
  const score: Score = {
    title: (textAt(root, 'work', 'work-title') || textAt(root, 'movement-title') || title).slice(0, 80),
    bpm: Math.max(20, Math.min(300, Math.round(read.find((r) => r.tempo)?.tempo ?? 100))),
    meter,
    tracks,
    notes,
    ...(composer ? { info: { composer: composer.slice(0, 80) } } : {}),
    ...(strings.some((i, k) => strings.indexOf(i) !== k) ? { ensemble: true } : {}),
  };
  return { score, notes: said };
}

/** Unpacks one file of a zip archive, refusing one that grows past the limit. */
async function inflate(data: Uint8Array, method: number): Promise<Uint8Array | null> {
  if (method === 0) return data.length <= MUSICXML_BYTES ? data : null;
  if (method !== 8) return null;
  const reader = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > MUSICXML_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(r.value);
  }
  const out = new Uint8Array(size);
  chunks.reduce((at, c) => (out.set(c, at), at + c.length), 0);
  return out;
}

/** The score inside an .mxl archive: the file its container names. */
async function unzipScore(bytes: Uint8Array): Promise<Uint8Array | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The list of files is at the end, after a record that says where it starts.
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  const files = new Map<string, { at: number; size: number; method: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < Math.min(view.getUint16(end + 10, true), 200); i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const length = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length));
    files.set(name, { at: view.getUint32(at + 42, true), size: view.getUint32(at + 20, true), method: view.getUint16(at + 10, true) });
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  const unpack = async (name: string) => {
    const f = files.get(name);
    if (!f || f.at + 30 > bytes.length) return null;
    const from = f.at + 30 + view.getUint16(f.at + 26, true) + view.getUint16(f.at + 28, true);
    return inflate(bytes.subarray(from, from + f.size), f.method);
  };
  const container = await unpack('META-INF/container.xml');
  const named = container && child(child(parseXml(new TextDecoder().decode(container)) ?? undefined, 'rootfiles'), 'rootfile')?.attrs['full-path'];
  return unpack(named || [...files.keys()].find((n) => !n.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(n)) || '');
}

/** A MusicXML file as it comes from disk, compressed or not. */
export async function readMusicXmlFile(bytes: Uint8Array, title?: string): Promise<MidiRead | Failed> {
  if (bytes.length > MUSICXML_BYTES) return { error: 'That file is larger than 8 MB.' };
  let data: Uint8Array | null = bytes;
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    try {
      data = await unzipScore(bytes);
    } catch {
      data = null;
    }
    if (!data) return { error: 'That compressed score could not be opened. Export it again, or as an uncompressed .musicxml file.' };
  }
  // Some programs write UTF-16, which says so in its first two bytes.
  const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
  return readMusicXml(new TextDecoder(encoding).decode(data), title);
}
