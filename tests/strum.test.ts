import { describe, expect, it } from 'vitest';
import { checkStrum, strumSummary, STRUM_SAMPLES, type StringCheck } from '@/lib/audio/strum';
import { getTuning } from '@/lib/theory/instruments';
import { midiToHz } from '@/lib/theory/notes';

const SR = 44100;

/** Numbers that repeat from run to run. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/**
 * A strum with exactly known pitches: each string is its partials, fading, slightly stiff (upper
 * partials run sharp), struck a few milliseconds after the one before, with a little room noise.
 */
function strum(pitches: (number | null)[], seed = 1) {
  const rand = random(seed);
  const out = new Float32Array(STRUM_SAMPLES);
  pitches.forEach((hz, i) => {
    if (hz === null) return;
    for (let h = 1; h <= 8; h++) {
      const f = h * hz * Math.sqrt(1 + 0.00008 * h * h);
      const phase = rand() * 2 * Math.PI;
      const amp = (0.12 / h) * (0.7 + 0.6 * rand());
      const late = i * 0.012 * SR;
      for (let k = 0; k < out.length; k++) {
        const t = (k + 0.2 * SR - late) / SR;
        out[k] += amp * Math.exp(-t * (0.6 + 0.15 * h)) * Math.sin(2 * Math.PI * f * t + phase);
      }
    }
  });
  for (let k = 0; k < out.length; k++) out[k] += (rand() - 0.5) * 0.002;
  return out;
}

const targetsOf = (id: string) => getTuning(id, 'standard').strings.map((m) => midiToHz(m));
const detune = (hz: number, cents: number) => hz * 2 ** (cents / 1200);
const off = (checks: StringCheck[] | null) => checks!.filter((c) => c.state === 'off').map((c) => c.index);

describe.each(['guitar', 'ukulele', 'bass4'])('a strum on %s', (id) => {
  const targets = targetsOf(id);

  it('finds nothing wrong when every string is in tune', () => {
    for (const seed of [1, 2, 3]) {
      const checks = checkStrum(strum(targets, seed), SR, targets)!;
      expect(off(checks)).toEqual([]);
      expect(checks.every((c) => c.state !== 'silent')).toBe(true);
    }
  });

  it.each(targets.map((_, i) => i))('names string %i, and only that one, when it is out', (i) => {
    for (const cents of [-30, 30]) {
      const checks = checkStrum(strum(targets.map((hz, j) => (j === i ? detune(hz, cents) : hz))), SR, targets)!;
      expect(off(checks)).toEqual([i]);
      expect(Math.sign(checks[i].cents!)).toBe(Math.sign(cents));
      expect(Math.abs(checks[i].cents! - cents)).toBeLessThan(10);
    }
  });
});

describe('what the strum check says', () => {
  const names = ['low E', 'A', 'D', 'G', 'B', 'high E'];
  const say = (states: StringCheck['state'][], off: Record<number, number> = {}) =>
    strumSummary(states.map((state, index) => ({ index, state, cents: off[index] ?? null })), names);

  it('passes a clean strum, and owns up to what it could not separate', () => {
    expect(say(['ok', 'ok', 'ok', 'ok', 'ok', 'ok'])).toMatchObject({ good: true, title: 'Sounds right. Ready to play!' });
    expect(say(['ok', 'ok', 'ok', 'ok', 'ok', 'shared']).detail).toMatch(/high E/);
  });

  it('names what is out', () => {
    expect(say(['ok', 'ok', 'ok', 'ok', 'off', 'ok'], { 4: -20 })).toMatchObject({ good: false, title: 'The B string sounds flat' });
    expect(say(['off', 'ok', 'ok', 'ok', 'off', 'ok'], { 0: 20, 4: -20 }).title).toBe('2 strings sound out of tune');
  });

  it('does not pass a strum it only half heard', () => {
    expect(say(['ok', 'ok', 'silent', 'ok', 'ok', 'ok'])).toMatchObject({ good: false, title: 'I did not hear the D string' });
    expect(say(['ok', 'silent', 'silent', 'silent', 'silent', 'shared']).title).toBe('I did not catch the whole strum');
  });
});

describe('a strum that cannot be judged', () => {
  const targets = targetsOf('guitar');

  it('is nothing when it is too quiet', () => {
    expect(checkStrum(new Float32Array(STRUM_SAMPLES), SR, targets)).toBeNull();
  });

  it('says which string it did not hear', () => {
    const checks = checkStrum(strum(targets.map((hz, i) => (i === 2 ? null : hz))), SR, targets)!;
    expect(checks[2].state).toBe('silent');
    expect(off(checks)).toEqual([]);
  });
});
