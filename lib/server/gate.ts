/**
 * Concurrency gate for coach runs on one instance. All visitors share one
 * FreeRouter key, and free upstreams slow down sharply when hit in parallel,
 * so at most `max` runs stream at once; up to `queue` more wait in order for
 * at most `waitMs`. Anything beyond that is told to come back shortly rather
 * than piling onto a saturated gateway.
 */
export class Gate {
  private running = 0;
  private waiters: Array<{ resolve: (release: () => void) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }> = [];

  constructor(
    private readonly max: number,
    private readonly queue: number,
    private readonly waitMs: number,
  ) {}

  get stats() {
    return { running: this.running, waiting: this.waiters.length };
  }

  /** Resolves with a release function (idempotent), or rejects with GateFullError. */
  acquire(signal?: AbortSignal): Promise<() => void> {
    if (this.running < this.max) {
      this.running++;
      return Promise.resolve(this.releaser());
    }
    if (this.waiters.length >= this.queue) return Promise.reject(new GateFullError());
    return new Promise((resolve, reject) => {
      const w = {
        resolve,
        reject,
        timer: setTimeout(() => {
          this.waiters = this.waiters.filter((x) => x !== w);
          reject(new GateFullError());
        }, this.waitMs),
      };
      this.waiters.push(w);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(w.timer);
          this.waiters = this.waiters.filter((x) => x !== w);
          reject(new GateFullError('aborted'));
        },
        { once: true },
      );
    });
  }

  private releaser(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.waiters.shift();
      if (next) {
        clearTimeout(next.timer);
        next.resolve(this.releaser()); // hand the slot straight over
      } else {
        this.running--;
      }
    };
  }
}

export class GateFullError extends Error {
  constructor(msg = 'busy') {
    super(msg);
    this.name = 'GateFullError';
  }
}

/** A setting that is missing, misspelt or negative falls back, instead of closing the gate with NaN. */
export const setting = (value: string | undefined, fallback: number, min = 0): number => {
  const n = value?.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= min ? n : fallback;
};

export const coachGate = new Gate(
  setting(process.env.COACH_MAX_CONCURRENT, 6, 1),
  setting(process.env.COACH_MAX_QUEUE, 24),
  setting(process.env.COACH_QUEUE_WAIT_MS, 25_000),
);
