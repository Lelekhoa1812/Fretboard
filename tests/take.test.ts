import { describe, expect, it } from 'vitest';
import { takeGain, takeOffset } from '@/lib/audio/take';

describe('recorded take', () => {
  it('raises a quiet recording, within limits', () => {
    expect(takeGain(Float32Array.of(0, -0.4, 0.2))).toBeCloseTo(2);
    expect(takeGain(Float32Array.of(0.01))).toBe(6);
    expect(takeGain(new Float32Array(4))).toBe(1);
  });
  it('starts playback where the music began', () => {
    expect(takeOffset(10, 12.5, 0.02)).toBeCloseTo(2.52);
    expect(takeOffset(12, 11, 0)).toBe(0);
  });
});
