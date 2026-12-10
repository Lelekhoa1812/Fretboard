/**
 * Turn detection for hands-free voice, as a pure state machine fed one frame at
 * a time (frame = ~32 ms of audio and its RMS loudness). No model: loudness
 * against an adaptive room-noise floor. Thresholds follow a tuned cascade
 * (Posthumous talk endpointer) and LiveKit's defaults, adjusted for a browser
 * with echo cancellation on.
 */
export interface EndpointConfig {
  frameMs: number;
  /** Speech must hold this long before a turn starts. */
  startMs: number;
  /** Silence after speech that ends the turn. */
  endSilenceMs: number;
  /** A short utterance (under shortMs of speech) waits longer: people pause mid-question. */
  shortMs: number;
  shortEndSilenceMs: number;
  /** Turns with less speech than this are dropped as blips (a cough, a pick on a string). */
  minSpeechMs: number;
  maxTurnMs: number;
  /** Absolute floor for "voiced", and the multiple of the room-noise floor above it. */
  minRms: number;
  noiseMultiple: number;
}

export const DEFAULT_ENDPOINT: EndpointConfig = {
  frameMs: 32,
  startMs: 120,
  endSilenceMs: 900,
  shortMs: 1500,
  shortEndSilenceMs: 1400,
  minSpeechMs: 250,
  maxTurnMs: 30_000,
  minRms: 0.008,
  noiseMultiple: 2,
};

export type EndpointEvent =
  | { type: 'start'; preRollFrames: number }
  | { type: 'end'; speechMs: number; turnMs: number }
  | { type: 'drop'; reason: 'blip' }
  | null;

export class Endpointer {
  private state: 'idle' | 'onset' | 'speaking' = 'idle';
  private noise = 0.006;
  private voicedRun = 0;
  private silenceRun = 0;
  private speechMs = 0;
  private turnMs = 0;
  constructor(readonly cfg: EndpointConfig = DEFAULT_ENDPOINT) {}

  get noiseFloor() {
    return this.noise;
  }
  get speaking() {
    return this.state === 'speaking';
  }
  threshold() {
    return Math.max(this.cfg.minRms, this.cfg.noiseMultiple * this.noise);
  }

  reset() {
    this.state = 'idle';
    this.voicedRun = this.silenceRun = this.speechMs = this.turnMs = 0;
  }

  push(rms: number): EndpointEvent {
    const { frameMs } = this.cfg;
    const voiced = rms >= this.threshold();
    if (this.state === 'idle' || this.state === 'onset') {
      if (!voiced) {
        // The floor only learns from quiet frames outside a turn, so speech cannot raise it.
        this.noise = Math.min(0.025, Math.max(0.003, this.noise * 0.95 + rms * 0.05));
        this.state = 'idle';
        this.voicedRun = 0;
        return null;
      }
      this.voicedRun += frameMs;
      this.state = 'onset';
      if (this.voicedRun >= this.cfg.startMs) {
        this.state = 'speaking';
        this.speechMs = this.voicedRun;
        this.turnMs = this.voicedRun;
        this.silenceRun = 0;
        return { type: 'start', preRollFrames: Math.round(this.voicedRun / frameMs) };
      }
      return null;
    }
    // speaking
    this.turnMs += frameMs;
    if (voiced) {
      this.speechMs += frameMs;
      this.silenceRun = 0;
    } else {
      this.silenceRun += frameMs;
    }
    const wait = this.speechMs < this.cfg.shortMs ? this.cfg.shortEndSilenceMs : this.cfg.endSilenceMs;
    if (this.silenceRun >= wait || this.turnMs >= this.cfg.maxTurnMs) {
      const speechMs = this.speechMs;
      const turnMs = this.turnMs;
      this.reset();
      if (speechMs < this.cfg.minSpeechMs) return { type: 'drop', reason: 'blip' };
      return { type: 'end', speechMs, turnMs };
    }
    return null;
  }
}

/**
 * Barge-in while the coach is speaking: duck at 250 ms of held speech, confirm
 * at 500 ms. The first second after the voice starts is used to measure how
 * loud the coach's own voice is at the microphone (browser speech synthesis is
 * not always removed by echo cancellation), and speech must then be clearly
 * louder than that echo. With headphones the echo is near zero, so the base
 * threshold applies.
 */
export class BargeIn {
  private run = 0;
  private gap = 0;
  private sinceSpeak = 0;
  private echo = 0;
  constructor(
    readonly duckMs = 250,
    readonly confirmMs = 500,
    readonly graceMs = 1000,
    readonly frameMs = 32,
  ) {}
  speakingStarted() {
    this.sinceSpeak = 0;
    this.run = this.gap = 0;
    this.echo = 0;
  }
  get echoLevel() {
    return this.echo;
  }
  push(rms: number, threshold: number): 'duck' | 'confirm' | 'clear' | null {
    this.sinceSpeak += this.frameMs;
    if (this.sinceSpeak < this.graceMs) {
      this.echo = Math.max(this.echo, rms);
      return null;
    }
    // The echo estimate keeps learning from quiet stretches, slowly, so it tracks volume changes.
    if (this.run === 0 && rms < this.echo) this.echo = this.echo * 0.995 + rms * 0.005;
    const voiced = rms >= Math.max(threshold, 0.012, this.echo * 2.2);
    if (voiced) {
      this.gap = 0;
      this.run += this.frameMs;
      if (this.run >= this.confirmMs) {
        this.run = 0;
        return 'confirm';
      }
      if (this.run === Math.ceil(this.duckMs / this.frameMs) * this.frameMs) return 'duck';
      return null;
    }
    // One quiet frame is tolerated inside a run; a second ends it.
    this.gap += 1;
    if (this.gap > 1 && this.run > 0) {
      const ducked = this.run >= this.duckMs;
      this.run = 0;
      return ducked ? 'clear' : null;
    }
    return null;
  }
}

const BACKCHANNEL = new Set(['mm', 'mhm', 'mm-hm', 'uh-huh', 'uh', 'um', 'hmm', 'yeah', 'yep', 'ok', 'okay', 'right', 'sure', 'cool', 'nice', 'ah', 'oh', 'yes']);

/** True when an interruption carried no request: nothing, a noise tag, or a short "mm-hm". */
export function isBackchannel(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || /^[([].*[)\]]$/.test(t)) return true;
  if (t.includes('?')) return false;
  const words = t.replace(/[^a-z' -]/g, ' ').split(/\s+/).filter(Boolean);
  return words.length <= 3 && words.every((w) => BACKCHANNEL.has(w));
}
