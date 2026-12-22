/**
 * Pure signal analysis used by the Listen tab. No browser APIs here, so the
 * detectors are unit-tested on synthetic audio.
 */

export interface PitchResult {
  hz: number;
  /** 0..1, 1 = perfectly periodic */
  clarity: number;
}

/**
 * YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002) with
 * cumulative-mean normalisation and parabolic interpolation.
 */
export function detectPitch(
  frame: Float32Array,
  sampleRate: number,
  opts: { minHz?: number; maxHz?: number; threshold?: number; minRms?: number } = {},
): PitchResult | null {
  const minHz = opts.minHz ?? 35;
  const maxHz = opts.maxHz ?? 1400;
  const threshold = opts.threshold ?? 0.12;
  const n = frame.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += frame[i] * frame[i];
  rms = Math.sqrt(rms / n);
  if (rms < (opts.minRms ?? 0.008)) return null;

  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));
  const W = n - maxTau;
  const d = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) {
      const x = frame[i] - frame[i + tau];
      s += x * x;
    }
    d[tau] = s;
  }
  // cumulative mean normalised difference
  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    cmnd[tau] = running === 0 ? 1 : (d[tau] * tau) / running;
  }
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= maxTau && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) {
    // no dip under threshold: take the global minimum if it is reasonably clear
    let best = minTau;
    for (let t = minTau; t <= maxTau; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.35) return null;
    tau = best;
  }
  let betterTau = tau;
  if (tau > 1 && tau < maxTau) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a + c - 2 * b;
    if (denom !== 0) betterTau = tau + (a - c) / (2 * denom);
  }
  return { hz: sampleRate / betterTau, clarity: Math.max(0, Math.min(1, 1 - cmnd[tau])) };
}

/** Nearest equal-tempered note and offset in cents (A4 = 440 Hz by default). */
export function nearestNote(hz: number, a4 = 440): { midi: number; cents: number } {
  const exact = 69 + 12 * Math.log2(hz / a4);
  const midi = Math.round(exact);
  return { midi, cents: Math.round((exact - midi) * 100) };
}

/** In-place iterative radix-2 FFT. re/im length must be a power of two. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * 12-bin chroma vector from a time-domain frame. Steps: Hann window and FFT;
 * per-semitone salience (peak magnitude within ±40 cents of each note from
 * C2 to C7, from interpolated spectral peaks); fold to pitch classes.
 * Overtones are left in: chord templates in matchChord model them.
 */
export function chroma(frame: Float32Array, sampleRate: number, maxHz = 1200, suppress = 0.8, a4 = 440): number[] | null {
  let n = 1;
  while (n < frame.length) n <<= 1;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let rms = 0;
  for (let i = 0; i < frame.length; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frame.length - 1));
    re[i] = frame[i] * w;
    rms += frame[i] * frame[i];
  }
  if (Math.sqrt(rms / frame.length) < 0.008) return null;
  fft(re, im);
  const half = n / 2;
  const mag = new Float32Array(half);
  for (let k = 0; k < half; k++) mag[k] = Math.hypot(re[k], im[k]);
  const binHz = sampleRate / n;

  const LO = 36; // C2
  const HI = 96; // C7
  // Spectral peaks with parabolic interpolation (on log magnitude) give each
  // partial's true frequency, which is then credited to its nearest note.
  const peakOnly = new Float32Array(HI + 1);
  let gmax = 0;
  for (let k = 1; k < half - 1; k++) if (mag[k] > gmax) gmax = mag[k];
  const kLo = Math.max(2, Math.floor(60 / binHz));
  const kHi = Math.min(half - 2, Math.ceil(maxHz / binHz));
  for (let k = kLo; k <= kHi; k++) {
    const m0 = mag[k];
    if (m0 < gmax * 0.04 || m0 <= mag[k - 1] || m0 < mag[k + 1]) continue;
    const la = Math.log(mag[k - 1] + 1e-9);
    const lb = Math.log(m0 + 1e-9);
    const lc = Math.log(mag[k + 1] + 1e-9);
    const den = la - 2 * lb + lc;
    const delta = den === 0 ? 0 : (0.5 * (la - lc)) / den;
    const hz = (k + delta) * binHz;
    const exact = 69 + 12 * Math.log2(hz / a4);
    const m = Math.round(exact);
    if (m < LO || m > HI || Math.abs(exact - m) > 0.4) continue;
    peakOnly[m] = Math.max(peakOnly[m], m0);
  }
  // A plucked string's overtones land on other chord tones (the 3rd partial of
  // E is B, the 5th is G♯). Taking each strong note's expected partials out of
  // the notes above it leaves the energy that is really there to be a tone.
  if (suppress > 0) {
    for (let m = LO; m <= HI; m++) {
      const s0 = peakOnly[m];
      if (s0 <= 0) continue;
      PARTIALS.slice(1).forEach((off, h) => {
        const j = m + off;
        if (j <= HI) peakOnly[j] = Math.max(0, peakOnly[j] - s0 * suppress * Math.pow(0.85, h));
      });
    }
  }
  // Ignore peaks far below the loudest note: room noise and window leakage.
  let top = 0;
  for (let m = LO; m <= HI; m++) if (peakOnly[m] > top) top = peakOnly[m];
  const out = new Array(12).fill(0);
  for (let m = LO; m <= HI; m++) if (peakOnly[m] >= top * 0.12) out[m % 12] += peakOnly[m];
  const max = Math.max(...out);
  if (max <= 0) return null;
  return out.map((v) => v / max);
}

/** Qualities the listener tries. Richer chords are named by the coach, not guessed from audio. */
export const LISTEN_QUALITIES = ['maj', 'm', '7', 'maj7', 'm7', 'sus2', 'sus4', 'dim', 'aug', 'm7b5', '6', 'm6', 'add9', '5'];

const PARTIALS = [0, 12, 19, 24, 28, 31]; // semitone offsets of partials 1..6

/**
 * Template matching (after Fujishima's pitch-class profiles): each candidate
 * chord becomes a 12-bin template of its tones, scored by cosine similarity
 * against the chroma. Overtones are removed from the chroma (see chroma()),
 * not modelled here: on recordings of a real guitar, templates with overtones
 * named the wrong root for most chords. `decay` > 0 brings the overtones back.
 */
export function matchChord(
  c: number[],
  qualities: { id: string; formula: string[] }[],
  semitonesOf: (token: string) => number,
  opts: { bassPc?: number; decay?: number; penalty?: number; dyadPenalty?: number } = {},
): { rootPc: number; quality: string; score: number }[] {
  const norm = Math.hypot(...c) || 1;
  const out: { rootPc: number; quality: string; score: number }[] = [];
  for (const q of qualities) {
    const steps = q.formula.map(semitonesOf);
    for (let root = 0; root < 12; root++) {
      const t = new Array(12).fill(0);
      for (const st of steps)
        PARTIALS.forEach((off, h) => {
          t[(root + st + off) % 12] += Math.pow(opts.decay ?? 0, h);
        });
      const tn = Math.hypot(...t);
      let dot = 0;
      for (let i = 0; i < 12; i++) dot += c[i] * t[i];
      let score = dot / (norm * tn);
      if (opts.bassPc !== undefined && opts.bassPc === root) score += 0.03;
      // Prefer triads: extra tones must earn their place, and a bare fifth is
      // only named when there is clearly no third.
      score -= Math.max(0, steps.length - 3) * (opts.penalty ?? 0.01);
      if (steps.length < 3) score -= opts.dyadPenalty ?? 0.12;
      out.push({ rootPc: root, quality: q.id, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Pitch classes that carry real energy in a chroma vector. */
export function activePitchClasses(c: number[], floor = 0.28): number[] {
  return c.map((v, i) => [v, i] as const).filter(([v]) => v >= floor).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, i]) => i);
}

/** Exponential moving average for chroma, to steady the read-out between frames. */
export function smoothChroma(prev: number[] | null, next: number[], alpha = 0.35): number[] {
  if (!prev) return next;
  return next.map((v, i) => prev[i] * (1 - alpha) + v * alpha);
}
