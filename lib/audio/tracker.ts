/**
 * Steadies raw pitch readings for the tuner. A plucked string reads a few
 * cents sharp for its first 100 ms, and as it decays the fundamental can fade
 * until the second harmonic wins, so the raw reading jumps an octave. The
 * tracker waits out the attack, undoes octave jumps that happen without a new
 * pluck, and reports the median of the last few readings.
 */

export interface TrackerOptions {
  /** Time after a new pluck before readings are trusted. */
  settleMs?: number;
  /** Readings kept for the median. */
  window?: number;
  /** A level this many times the previous one counts as a new pluck. */
  onsetRatio?: number;
}

export class PitchTracker {
  private hist: number[] = [];
  private lastRms = 0;
  private onsetAt = -Infinity;
  private ref: number | null = null;
  private readonly settleMs: number;
  private readonly window: number;
  private readonly onsetRatio: number;

  constructor(o: TrackerOptions = {}) {
    this.settleMs = o.settleMs ?? 120;
    this.window = o.window ?? 5;
    this.onsetRatio = o.onsetRatio ?? 1.6;
  }

  reset() {
    this.hist = [];
    this.ref = null;
    this.lastRms = 0;
    this.onsetAt = -Infinity;
  }

  /** Feed one analysis frame. Returns a steady frequency in Hz, or null while settling or silent. */
  push(hz: number | null, rms: number, tMs: number): number | null {
    const onset = rms > this.lastRms * this.onsetRatio && rms > 0.01;
    this.lastRms = onset ? rms : Math.max(rms, this.lastRms * 0.9);
    if (onset) {
      this.onsetAt = tMs;
      this.hist = [];
      this.ref = null;
    }
    if (hz == null) return this.median();
    if (tMs - this.onsetAt < this.settleMs) return null;

    let f = hz;
    if (this.ref) {
      const cents = 1200 * Math.log2(f / this.ref);
      // The note has not been plucked again, so a jump of an octave is the decaying string's
      // second (or third) harmonic taking over: fold it back to the established pitch.
      for (const oct of [1, 2, 3]) {
        if (Math.abs(Math.abs(cents) - 1200 * oct) < 60) {
          f = hz / Math.pow(2, Math.sign(cents) * oct);
          break;
        }
      }
    }
    this.hist.push(f);
    if (this.hist.length > this.window) this.hist.shift();
    if (this.ref == null && this.hist.length >= 2) this.ref = this.median();
    return this.median();
  }

  private median(): number | null {
    if (!this.hist.length) return null;
    const c = this.hist.map((x) => 1200 * Math.log2(x / 440)).sort((a, b) => a - b);
    const m = c.length >> 1;
    const cents = c.length % 2 ? c[m] : (c[m - 1] + c[m]) / 2;
    return 440 * Math.pow(2, cents / 1200);
  }
}
