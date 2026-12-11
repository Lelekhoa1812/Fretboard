'use client';

import { midiToHz } from '../theory/notes';

/**
 * Plucked-string playback (Karplus–Strong), rendered once per pitch into an
 * AudioBuffer and cached. Created lazily on the first user gesture, so the
 * page never starts audio on its own.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const cache = new Map<number, AudioBuffer>();
const active = new Set<AudioBufferSourceNode>();

function audio(): AudioContext {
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
export function strum(midis: number[], opts: { gapMs?: number; when?: number; gain?: number; dir?: 'down' | 'up'; duration?: number } = {}) {
  const c = audio();
  const start = opts.when ?? c.currentTime + 0.02;
  const gap = (opts.gapMs ?? 28) / 1000;
  const sorted = [...midis].sort((a, b) => a - b);
  if (opts.dir === 'up') sorted.reverse();
  sorted.forEach((m, i) => {
    const src = c.createBufferSource();
    src.buffer = bufferFor(m);
    const g = c.createGain();
    const at = start + i * gap;
    const level = (opts.gain ?? 0.9) / Math.sqrt(Math.max(1, midis.length) * 0.6);
    g.gain.setValueAtTime(level, at);
    src.connect(g).connect(master!);
    src.start(at);
    // stop() is only allowed after start().
    if (opts.duration !== undefined) {
      const end = at + Math.max(0.02, opts.duration);
      g.gain.setValueAtTime(level, end - 0.015);
      g.gain.linearRampToValueAtTime(0, end);
      src.stop(end + 0.01);
    }
    active.add(src);
    src.onended = () => active.delete(src);
  });
}

const clicks = new Set<OscillatorNode>();

/** A short metronome tick; the first beat of a bar is higher. */
export function click(when: number, accent = false) {
  const c = audio();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.frequency.value = accent ? 1760 : 1175;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(accent ? 0.35 : 0.2, when + 0.002);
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
