import type { PNote, Score, Track } from './score';

/**
 * Standard MIDI files in and out of the Playground.
 *
 * Reading handles format 0 and 1 files timed in pulses per quarter note: running status, note on
 * and off (a note on with velocity 0 is an off), programme changes for the sound, track names,
 * the first tempo and time signature. Channel 10 (percussion) has no pitches to learn and is
 * skipped. A file is data from outside, so every length is checked against the bytes there are.
 */

export const MIDI_LIMITS = { bytes: 2_000_000, notes: 20_000, tracks: 32 };

/** General MIDI programme (0-based) to a Playground sound and the instrument it is written for. */
export function gmSound(program: number): { voice: string; instrument: string; name: string } {
  const p = program & 0x7f;
  if (p <= 7) return { voice: 'piano', instrument: 'piano', name: 'Piano' };
  if (p <= 15) return { voice: 'xylophone', instrument: 'piano', name: 'Tuned percussion' };
  if (p <= 23) return { voice: 'organ', instrument: 'piano', name: 'Organ' };
  if (p === 24) return { voice: 'guitar-nylon', instrument: 'guitar', name: 'Classical guitar' };
  if (p === 25) return { voice: 'guitar-acoustic', instrument: 'guitar', name: 'Acoustic guitar' };
  if (p <= 31) return { voice: 'guitar-electric', instrument: 'guitar', name: 'Electric guitar' };
  if (p <= 39) return { voice: 'bass-electric', instrument: 'bass4', name: 'Bass' };
  if (p === 40) return { voice: 'violin', instrument: 'violin', name: 'Violin' };
  if (p === 41) return { voice: 'viola', instrument: 'viola', name: 'Viola' };
  if (p === 42) return { voice: 'cello', instrument: 'cello', name: 'Cello' };
  if (p === 43) return { voice: 'contrabass', instrument: 'cello', name: 'Double bass' };
  if (p === 46) return { voice: 'harp', instrument: 'piano', name: 'Harp' };
  if (p <= 55) return { voice: 'violin', instrument: 'violin', name: 'Strings' };
  if (p <= 63) return { voice: 'trumpet', instrument: 'piano', name: 'Brass' };
  if (p <= 71) return { voice: p <= 67 ? 'saxophone' : 'clarinet', instrument: 'piano', name: p <= 67 ? 'Saxophone' : 'Reed' };
  if (p <= 79) return { voice: 'flute', instrument: 'piano', name: 'Flute' };
  return { voice: 'piano', instrument: 'piano', name: 'Synth' };
}

/** The General MIDI programme for a Playground sound, for writing files. */
export function gmProgram(voice: string): number {
  return (
    ({
      piano: 0,
      organ: 19,
      xylophone: 13,
      'guitar-nylon': 24,
      'guitar-acoustic': 25,
      'guitar-electric': 27,
      pluck: 25,
      harp: 46,
      'bass-electric': 33,
      violin: 40,
      viola: 41,
      cello: 42,
      contrabass: 43,
      trumpet: 56,
      saxophone: 65,
      clarinet: 71,
      flute: 73,
    } as Record<string, number>)[voice] ?? 0
  );
}

interface RawNote {
  midi: number;
  on: number;
  off: number;
  channel: number;
}

interface RawTrack {
  name?: string;
  notes: RawNote[];
  /** Programme per channel, the first one set. */
  program: Map<number, number>;
}

export interface MidiRead {
  score: Score;
  /** What was left out or guessed, said plainly. */
  notes: string[];
}

/**
 * Reads a standard MIDI file into a Playground score. Errors say what is wrong in plain words.
 */
export function readMidi(bytes: Uint8Array, title = 'Imported piece'): MidiRead | { error: string } {
  if (bytes.length > MIDI_LIMITS.bytes) return { error: 'That MIDI file is larger than 2 MB.' };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.length < 14 || tag(0) !== 'MThd') return { error: 'That is not a MIDI file (no MThd header).' };
  const headLen = view.getUint32(4);
  const format = view.getUint16(8);
  const declared = view.getUint16(10);
  const division = view.getUint16(12);
  if (format > 2) return { error: `MIDI format ${format} is not one this app reads.` };
  if (format === 2) return { error: 'This MIDI file holds separate patterns (format 2), not one piece.' };
  if (division & 0x8000) return { error: 'This MIDI file is timed in frames (SMPTE), not beats; export it with beats.' };
  const ppq = division || 480;
  const said: string[] = [];

  let tempo = 500_000; // microseconds per quarter note: 120 bpm
  let tempoSet = false;
  let tempoChanges = 0;
  let meter: [number, number] = [4, 4];
  let meterSet = false;
  let total = 0;
  const tracks: RawTrack[] = [];
  let pos = 8 + headLen;
  for (let t = 0; t < declared && pos + 8 <= bytes.length; t++) {
    const id = tag(pos);
    const len = view.getUint32(pos + 4);
    const start = pos + 8;
    const end = Math.min(bytes.length, start + len);
    pos = start + len;
    if (id !== 'MTrk') {
      t--; // an unknown chunk is skipped, as the format asks
      continue;
    }
    if (tracks.length >= MIDI_LIMITS.tracks) break;
    const track: RawTrack = { notes: [], program: new Map() };
    const open = new Map<number, { on: number; channel: number }>(); // key: channel * 128 + note
    let i = start;
    let tick = 0;
    let status = 0;
    const vlq = () => {
      let v = 0;
      for (let k = 0; k < 4 && i < end; k++) {
        const b = bytes[i++];
        v = (v << 7) | (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
      return v;
    };
    const close = (key: number, at: number) => {
      const o = open.get(key);
      if (!o) return;
      open.delete(key);
      if (at > o.on) track.notes.push({ midi: key % 128, on: o.on, off: at, channel: o.channel });
    };
    while (i < end) {
      tick += vlq();
      if (i >= end) break;
      let b = bytes[i];
      if (b & 0x80) {
        i++;
        if (b < 0xf0) status = b;
      } else if (status) b = status; // running status: the data byte is read below
      else break; // data with no status: the track is damaged
      if (b === 0xff) {
        const type = bytes[i++];
        const l = vlq();
        const at = i;
        i += l;
        if (i > end) break;
        if (type === 0x2f) break;
        if (type === 0x03 && l > 0 && !track.name) track.name = new TextDecoder('utf-8').decode(bytes.subarray(at, at + Math.min(l, 60))).replace(/[\x00-\x1f]/g, '').trim().replace(/\s*:$/, '') || undefined;
        if (type === 0x51 && l === 3) {
          const us = (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];
          if (!tempoSet) {
            tempo = us || tempo;
            tempoSet = true;
          } else if (us !== tempo) tempoChanges++;
        }
        if (type === 0x58 && l >= 2 && !meterSet) {
          const den = 2 ** bytes[at + 1];
          if (bytes[at] > 0 && bytes[at] <= 16 && [2, 4, 8, 16].includes(den)) meter = [bytes[at], den];
          meterSet = true;
        }
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        i += vlq(); // system exclusive: skipped
        continue;
      }
      const kind = b & 0xf0;
      const channel = b & 0x0f;
      const d1 = bytes[i++] ?? 0;
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : bytes[i++] ?? 0;
      if (channel === 9) continue; // percussion
      if (kind === 0x90 && d2 > 0) {
        const key = channel * 128 + d1;
        close(key, tick); // the same key struck again ends the last one
        open.set(key, { on: tick, channel });
      } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) close(channel * 128 + d1, tick);
      else if (kind === 0xc0 && !track.program.has(channel)) track.program.set(channel, d1);
    }
    for (const key of [...open.keys()]) close(key, tick);
    total += track.notes.length;
    if (total > MIDI_LIMITS.notes) return { error: `That piece has more than ${MIDI_LIMITS.notes.toLocaleString('en-AU')} notes, too many to practise here.` };
    tracks.push(track);
  }
  if (!tracks.length) return { error: 'No tracks were found in that MIDI file.' };

  // Parts: each track with notes, and within a format 0 file each channel.
  interface Part {
    name?: string;
    notes: RawNote[];
    program: number;
  }
  const parts: Part[] = [];
  for (const t of tracks) {
    const channels = [...new Set(t.notes.map((n) => n.channel))];
    const split = channels.length > 1;
    for (const c of channels) {
      const notes = t.notes.filter((n) => n.channel === c);
      parts.push({ name: split ? undefined : t.name, notes, program: t.program.get(c) ?? tracks.find((x) => x.program.has(c))?.program.get(c) ?? 0 });
    }
  }
  if (!parts.length) return { error: 'That MIDI file has no notes to play (only drums, or nothing at all).' };
  if (tempoChanges) said.push('The tempo changes during the piece; it plays at its opening tempo.');

  const q = (ticks: number) => Math.round((ticks / ppq) * 480) / 480; // beats, to a 480th
  const avg = (p: Part) => p.notes.reduce((a, n) => a + n.midi, 0) / p.notes.length;
  const allPiano = parts.every((p) => gmSound(p.program).instrument === 'piano' && gmSound(p.program).voice === 'piano');
  // One piano part covering both clefs becomes two hands, split at middle C, as a teacher would.
  if (allPiano && parts.length === 1) {
    const p = parts[0];
    const lo = Math.min(...p.notes.map((n) => n.midi));
    const hi = Math.max(...p.notes.map((n) => n.midi));
    if (lo < 55 && hi > 64) {
      parts.splice(0, 1, { name: 'Right hand', notes: p.notes.filter((n) => n.midi >= 60), program: p.program }, { name: 'Left hand', notes: p.notes.filter((n) => n.midi < 60), program: p.program });
      said.push('The piano part was split into hands at middle C.');
    }
  }
  // Piano music in two parts reads as two hands: the higher one first (right hand).
  if (allPiano && parts.length === 2) {
    parts.sort((a, b) => avg(b) - avg(a));
    parts[0].name = 'Right hand';
    parts[1].name = 'Left hand';
  }
  const kept = parts.filter((p) => p.notes.length);
  const tracksOut: Track[] = kept.map((p, id) => {
    const s = gmSound(p.program);
    const named = p.name && !/^(track|staff|untitled)\s*\d*$/i.test(p.name) ? p.name : null;
    return { id, name: (named ?? (kept.length > 1 ? `${s.name} ${id + 1}` : s.name)).slice(0, 30), voice: s.voice, instrument: s.instrument, tuning: 'standard' };
  });
  const notes: PNote[] = kept.flatMap((p, track) => p.notes.map((n) => ({ midi: n.midi, start: q(n.on), dur: Math.max(1 / 32, q(n.off) - q(n.on)), track })));
  // Two tracks that each name a guitar (or violin, cello…) are two players, as in a duet.
  const stringParts = tracksOut.map((t) => t.instrument).filter((i) => i !== 'piano');
  const ensemble = stringParts.some((i, k) => stringParts.indexOf(i) !== k);
  notes.sort((a, b) => a.start - b.start || a.track - b.track || b.midi - a.midi);
  // Leading silence (a pickup bar of rests) is trimmed to a whole bar.
  const first = notes.length ? notes[0].start : 0;
  const bar = (meter[0] * 4) / meter[1];
  const shift = Math.floor(first / bar) * bar;
  if (shift > 0) for (const n of notes) n.start -= shift;
  return {
    score: { title: title.slice(0, 80), bpm: Math.max(20, Math.min(300, Math.round(60_000_000 / tempo))), meter, tracks: tracksOut, notes, ...(ensemble ? { ensemble: true } : {}) },
    notes: said,
  };
}

/** Writes a score as a format 1 MIDI file: a tempo track, then one track per Playground track. */
export function writeMidi(score: Score): Uint8Array {
  const ppq = 480;
  const out: number[] = [];
  const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const u16 = (v: number) => [(v >>> 8) & 255, v & 255];
  const vlq = (v: number) => {
    const b = [v & 0x7f];
    while ((v >>= 7)) b.unshift((v & 0x7f) | 0x80);
    return b;
  };
  const chunk = (id: string, data: number[]) => out.push(...[...id].map((c) => c.charCodeAt(0)), ...u32(data.length), ...data);
  const text = (type: number, s: string) => {
    const b = [...new TextEncoder().encode(s.slice(0, 60))];
    return [0, 0xff, type, ...vlq(b.length), ...b];
  };
  const tracks = score.tracks.filter((t) => !t.muted || score.tracks.length === 1);
  chunk('MThd', [...u16(1), ...u16(tracks.length + 1), ...u16(ppq)]);
  const us = Math.round(60_000_000 / score.bpm);
  const dd = Math.round(Math.log2(score.meter[1]));
  chunk('MTrk', [...text(0x03, score.title), 0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x58, 4, score.meter[0], dd, 24, 8, 0, 0xff, 0x2f, 0]);
  tracks.forEach((t, i) => {
    const ch = i >= 9 ? i + 1 : i; // never channel 10, the drums
    const ev: Array<{ at: number; data: number[] }> = [];
    for (const n of score.notes.filter((x) => x.track === t.id)) {
      const on = Math.round(n.start * ppq);
      const off = Math.max(on + 1, Math.round((n.start + n.dur) * ppq));
      ev.push({ at: on, data: [0x90 | (ch & 15), n.midi & 127, 80] }, { at: off, data: [0x80 | (ch & 15), n.midi & 127, 0] });
    }
    // Offs before ons at the same tick, so a repeated note is struck again.
    ev.sort((a, b) => a.at - b.at || (a.data[0] & 0xf0) - (b.data[0] & 0xf0));
    const data = [...text(0x03, t.name), 0, 0xc0 | (ch & 15), gmProgram(t.voice)];
    let last = 0;
    for (const e of ev) {
      data.push(...vlq(e.at - last), ...e.data);
      last = e.at;
    }
    data.push(0, 0xff, 0x2f, 0);
    chunk('MTrk', data);
  });
  return new Uint8Array(out);
}
