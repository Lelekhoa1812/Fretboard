'use client';

import { midiToHz } from '../theory/notes';
import { SAMPLE_NOTES as SAMPLE_LIST, VOICE_BY_ID, nearestSample, type Voice } from './voices';
import { playSession } from '../device';

/**
 * Plucked-string playback (Karplus–Strong), rendered once per pitch into an
 * AudioBuffer and cached. Created lazily on the first user gesture, so the
 * page never starts audio on its own.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const cache = new Map<number, AudioBuffer>();
const active = new Set<AudioBufferSourceNode>();

/** The reference pitch everything sounds at: A4 in hertz. Recordings and synth strings are made at 440. */
let bend = 1;
export function tuneTo(a4: number) {
  bend = a4 > 0 ? a4 / 440 : 1;
}

function audio(): AudioContext {
  playSession();
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function renderPluck(sampleRate: number, hz: number, seconds = 2.4, brightness = 0.5): Float32Array {
  const n = Math.floor(sampleRate * seconds);
  const out = new Float32Array(n);
  const period = Math.max(2, Math.round(sampleRate / hz));
  const buf = new Float32Array(period);
  // Excitation: noise, low-passed by brightness, for a softer pick attack.
  let prev = 0;
  for (let i = 0; i < period; i++) {
    const r = Math.random() * 2 - 1;
    prev = prev + (r - prev) * (0.35 + brightness * 0.6);
    buf[i] = prev;
  }
  // Damping grows with pitch so high notes decay faster, like a real string.
  const decay = 0.996 - Math.min(0.012, hz / 90000);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const a = buf[idx];
    const b = buf[(idx + 1) % period];
    const v = decay * 0.5 * (a + b);
    buf[idx] = v;
    out[i] = a;
    idx = (idx + 1) % period;
  }
  // Short fade-in avoids a click; fade-out avoids truncation.
  for (let i = 0; i < 64 && i < n; i++) out[i] *= i / 64;
  const fade = Math.floor(sampleRate * 0.3);
  for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
  return out;
}

function bufferFor(midi: number): AudioBuffer {
  const c = audio();
  let b = cache.get(midi);
  if (!b) {
    const data = renderPluck(c.sampleRate, midiToHz(midi), midi < 45 ? 3.2 : 2.4, midi < 45 ? 0.35 : 0.55);
    b = c.createBuffer(1, data.length, c.sampleRate);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    cache.set(midi, b);
  }
  return b;
}

// ---- Sampled voices ---------------------------------------------------------------------------

/** Decoded samples by "folder/note", with a gain that evens out how loud each recording is. */
const samples = new Map<string, { buffer: AudioBuffer; norm: number }>();
const loading = new Map<string, Promise<void>>();
let voiceId = 'guitar-acoustic';

/** The voice strum, pluck and playNotes use from now on. Starts loading its samples. */
export function setVoice(id: string) {
  if (!VOICE_BY_ID.has(id)) return;
  voiceId = id;
  if (ctx) void loadVoice(id);
}

export function currentVoice(): string {
  return voiceId;
}

/** Fetches and decodes a voice's samples once; until they arrive its notes play on the synth string. */
export function loadVoice(id: string): Promise<void> {
  const v = VOICE_BY_ID.get(id);
  if (!v || !v.sources.length) return Promise.resolve();
  const have = loading.get(id);
  if (have) return have;
  const c = audio();
  const p = Promise.all(
    v.sources.flatMap((folder) =>
      (SAMPLE_LIST[folder] ?? []).map(async (note) => {
        const key = `${folder}/${note}`;
        if (samples.has(key)) return;
        try {
          const res = await fetch(`/samples/${folder}/${note}.mp3`);
          if (!res.ok) return;
          const buffer = await c.decodeAudioData(await res.arrayBuffer());
          // Peak of the attack, so a quiet recording is not drowned by a loud neighbour.
          const d = buffer.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < Math.min(d.length, buffer.sampleRate * 0.6); i++) peak = Math.max(peak, Math.abs(d[i]));
          samples.set(key, { buffer, norm: peak > 0.01 ? 0.7 / peak : 1 });
        } catch {
          /* offline or blocked: this note falls back to the synth string */
        }
      }),
    ),
  ).then(() => undefined);
  loading.set(id, p);
  // A failed load may be retried later, for example when the connection comes back.
  p.then(() => {
    if (!v.sources.every((f) => (SAMPLE_LIST[f] ?? []).every((n) => samples.has(`${f}/${n}`)))) loading.delete(id);
  });
  return p;
}


export function voiceReady(id: string): boolean {
  const v = VOICE_BY_ID.get(id);
  if (!v) return false;
  return !v.sources.length || v.sources.some((f) => (SAMPLE_LIST[f] ?? []).some((n) => samples.has(`${f}/${n}`)));
}

/**
 * One note on a voice, starting at `at`. Plucked and struck voices ring out (or are damped after
 * `duration`); sustained ones hold, looping a steady stretch, for `duration` (default one second).
 * Returns the node and its gain so a held note can be released later.
 */
function voiceNote(v: Voice, midi: number, at: number, level: number, duration?: number): { src: AudioBufferSourceNode; g: GainNode } {
  const c = audio();
  const near = v.sources.length ? nearestSample(v, midi) : null;
  const sample = near ? samples.get(`${near.folder}/${near.note}`) : undefined;
  if (!sample && v.sources.length) void loadVoice(v.id);
  const src = c.createBufferSource();
  const g = c.createGain();
  if (sample && near) {
    src.buffer = sample.buffer;
    src.playbackRate.value = Math.pow(2, (midi - near.note) / 12) * bend;
    level *= sample.norm * v.gain;
    if (v.sustain) {
      src.loop = true;
      src.loopStart = Math.min(0.7, sample.buffer.duration * 0.25);
      src.loopEnd = Math.max(src.loopStart + 0.3, sample.buffer.duration - 0.5);
    }
  } else {
    src.buffer = bufferFor(midi);
    src.playbackRate.value = bend;
  }
  const attack = v.sustain ? 0.04 : 0.003;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime(level, at + attack);
  src.connect(g).connect(master!);
  src.start(at);
  const hold = duration ?? (v.sustain ? 1 : undefined);
  // A plucked note given a length is damped by the hand, quickly; other voices fade as they would.
  if (hold !== undefined) release({ src, g }, at + Math.max(attack + 0.01, hold), v.family === 'plucked' ? 0.04 : v.release, level);
  active.add(src);
  src.onended = () => active.delete(src);
  return { src, g };
}

function release(n: { src: AudioBufferSourceNode; g: GainNode }, end: number, seconds: number, level?: number) {
  const g = n.g.gain;
  if (level !== undefined) g.setValueAtTime(level, end);
  else {
    g.cancelScheduledValues(end);
    g.setValueAtTime(g.value, end);
  }
  g.exponentialRampToValueAtTime(0.0001, end + Math.max(0.02, seconds));
  try {
    n.src.stop(end + Math.max(0.02, seconds) + 0.02);
  } catch {
    /* already stopped */
  }
}

/** Plays one note now or at `when` on a voice (the current one by default). */
export function playNote(midi: number, o: { when?: number; duration?: number; gain?: number; voice?: string } = {}): { cancel: () => void } {
  const c = audio();
  const v = VOICE_BY_ID.get(o.voice ?? voiceId) ?? VOICE_BY_ID.get('pluck')!;
  const n = voiceNote(v, midi, o.when ?? c.currentTime + 0.01, o.gain ?? 0.8, o.duration);
  // Cancelling silences a note already sounding and drops one still waiting to start.
  return {
    cancel: () => {
      try {
        n.g.gain.cancelScheduledValues(0);
        n.g.gain.setValueAtTime(n.g.gain.value, c.currentTime);
        n.g.gain.linearRampToValueAtTime(0, c.currentTime + 0.05);
        n.src.stop(c.currentTime + 0.06);
      } catch {
        /* never started or already over */
      }
    },
  };
}

/** A note held down on a virtual instrument: it sounds until `stop()`. */
export function holdNote(midi: number, o: { voice?: string; gain?: number } = {}): { stop: () => void } {
  const c = audio();
  const v = VOICE_BY_ID.get(o.voice ?? voiceId) ?? VOICE_BY_ID.get('pluck')!;
  // Plucked voices ring out on their own; held, they are damped only when let go.
  const n = voiceNote(v, midi, c.currentTime + 0.005, o.gain ?? 0.8, v.sustain ? 60 : undefined);
  return { stop: () => release(n, audio().currentTime, v.release) };
}

/**
 * Notes that sound on and on, to tune by ear against. A soft, plain tone with enough overtones to
 * hear beats against it. It is not one of the sounds `stopAll` cuts: only `stop` ends it.
 */
export function drone(midis: number[]): { stop: () => void } {
  const c = audio();
  const out = c.createGain();
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1400;
  out.gain.setValueAtTime(0, c.currentTime);
  out.gain.linearRampToValueAtTime(0.22 / Math.max(1, midis.length), c.currentTime + 0.4);
  filter.connect(out).connect(master!);
  const tones = midis.map((m) => {
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = midiToHz(m) * bend;
    osc.connect(filter);
    osc.start();
    return osc;
  });
  return {
    stop: () => {
      out.gain.cancelScheduledValues(c.currentTime);
      out.gain.setValueAtTime(out.gain.value, c.currentTime);
      out.gain.linearRampToValueAtTime(0, c.currentTime + 0.15);
      for (const t of tones) t.stop(c.currentTime + 0.2);
    },
  };
}

/** Turns a recording back into sound that can be started to the sample. */
export function decodeAudio(data: ArrayBuffer): Promise<AudioBuffer> {
  return audio().decodeAudioData(data);
}

/** Plays a recording from `offset` seconds in. `stopAll` leaves it alone: only `stop` ends it. */
export function playBuffer(buffer: AudioBuffer, when: number, offset: number, gain: number): { stop: () => void } {
  const c = audio();
  const src = c.createBufferSource();
  const g = c.createGain();
  src.buffer = buffer;
  g.gain.value = gain;
  src.connect(g).connect(master!);
  src.start(when, offset);
  return {
    stop: () => {
      try {
        src.stop();
      } catch {
        /* already over */
      }
    },
  };
}

export function stopAll() {
  for (const s of active) {
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
  }
  active.clear();
  for (const o of clicks) {
    try {
      o.stop();
    } catch {
      /* already stopped */
    }
  }
  clicks.clear();
}

/**
 * Strum notes, low to high by default (`dir: 'up'` goes high to low). `gapMs`
 * is the spread between strings; `duration` damps the notes after that many
 * seconds, for choked chords and muted chucks.
 */
export function strum(midis: number[], opts: { gapMs?: number; when?: number; gain?: number; dir?: 'down' | 'up'; duration?: number; voice?: string } = {}) {
  const c = audio();
  const start = opts.when ?? c.currentTime + 0.02;
  const gap = (opts.gapMs ?? 28) / 1000;
  const sorted = [...midis].sort((a, b) => a - b);
  if (opts.dir === 'up') sorted.reverse();
  const v = VOICE_BY_ID.get(opts.voice ?? voiceId) ?? VOICE_BY_ID.get('pluck')!;
  sorted.forEach((m, i) => {
    const at = start + i * gap;
    const level = (opts.gain ?? 0.9) / Math.sqrt(Math.max(1, midis.length) * 0.6);
    voiceNote(v, m, at, level, opts.duration);
  });
}

const clicks = new Set<OscillatorNode>();

/** A short metronome tick; the first beat of a bar is higher, and `level` below 1 makes a quieter one. */
export function click(when: number, accent = false, level = 1) {
  const c = audio();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime((accent ? 0.35 : 0.2) * level, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
  osc.connect(g).connect(master!);
  osc.start(when);
  osc.stop(when + 0.06);
  clicks.add(osc);
  osc.onended = () => clicks.delete(osc);
}

export function pluck(midi: number) {
  strum([midi], { gapMs: 0 });
}

/** How long after it is played a sound is heard, as far as the browser knows, in seconds. */
export function outputDelay(): number {
  return ctx ? ctx.outputLatency || ctx.baseLatency || 0 : 0;
}

export function now(): number {
  return audio().currentTime;
}

/** Ear-training playback: notes one after another (up or down as given), together, or strummed. */
export function playNotes(midis: number[], style: 'up' | 'down' | 'together' | 'chord' | 'arpeggio') {
  stopAll();
  const c = audio();
  const t = c.currentTime + 0.05;
  if (style === 'together') strum(midis, { when: t, gapMs: 0 });
  else if (style === 'chord') strum(midis, { when: t, gapMs: 30 });
  else midis.forEach((m, i) => strum([m], { when: t + i * (style === 'arpeggio' ? 0.45 : 0.8), gapMs: 0 }));
}
