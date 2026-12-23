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
  /** The player struck again: the next steady reading counts, even of the note still ringing. */
  rearm(): void;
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
  /** The note that was ringing when the player struck again. */
  let struck: number | null = null;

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
      // Straight after a stroke the old note can still be in the reading, so it needs one frame more.
      if (count === (midi === struck ? agree + 1 : agree) && midi !== sounding) {
        sounding = midi;
        struck = null;
        return midi;
      }
      return null;
    },
    rearm() {
      struck = sounding;
      candidate = null;
      count = 0;
      sounding = null;
    },
    reset() {
      struck = null;
      candidate = null;
      count = 0;
      sounding = null;
      silent = 0;
    },
  };
}

/**
 * Hears a new pluck or bow stroke as a sudden rise in level, which a pitch reading alone cannot:
 * struck again while ringing, a note keeps the same pitch and never falls silent.
 */
export function createAttackDetector(o: { rise?: number; floor?: number; gap?: number } = {}) {
  const rise = o.rise ?? 1.7;
  const floor = o.floor ?? 0.02;
  /** Frames after an attack in which the same stroke may still be getting louder. */
  const gap = o.gap ?? 4;
  let last = 0;
  let since = gap;
  return (level: number): boolean => {
    const struck = since >= gap && level > floor && level > last * rise;
    since = struck ? 0 : since + 1;
    last = level;
    return struck;
  };
}
