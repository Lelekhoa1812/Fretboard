/**
 * Turns a stream of steady pitch readings (one MIDI note or silence per analysis frame) into note onsets:
 * a note is reported once when it starts, not on every frame it sounds. A note must be heard in consecutive
 * frames before it counts, a reading well out of tune is ignored, and a note is re-armed only after the
 * sound has stopped for a few frames, so a flickering detector does not repeat a held note.
 */

export interface OnsetOptions {
  /** Consecutive frames that must agree on a note before it counts. */
  agree?: number;
  /** Silent frames that end a note, so the next attack counts again. */
  release?: number;
  /** A reading further than this from the equal-tempered note is ignored. */
  maxCents?: number;
}

export interface OnsetDetector {
  /** Feed one frame: a MIDI note with its offset in cents, or null for silence or no clear pitch. Returns the onset note, if one starts now. */
  push(midi: number | null, cents: number): number | null;
  reset(): void;
}

export function createOnsetDetector(o: OnsetOptions = {}): OnsetDetector {
  const agree = o.agree ?? 2;
  const release = o.release ?? 3;
  const maxCents = o.maxCents ?? 30;
  let candidate: number | null = null;
  let count = 0;
  let sounding: number | null = null;
  let silent = 0;

  return {
    push(midi, cents) {
      if (midi == null) {
        candidate = null;
        count = 0;
        silent += 1;
        if (silent >= release) sounding = null;
        return null;
      }
      silent = 0;
      if (Math.abs(cents) > maxCents) {
        candidate = null;
        count = 0;
        return null;
      }
      if (midi === candidate) count += 1;
      else {
        candidate = midi;
        count = 1;
      }
      if (count === agree && midi !== sounding) {
        sounding = midi;
        return midi;
      }
      return null;
    },
    reset() {
      candidate = null;
      count = 0;
      sounding = null;
      silent = 0;
    },
  };
}
