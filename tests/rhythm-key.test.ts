import { describe, expect, it } from 'vitest';
import { patternKey } from '../lib/theory/rhythm';

describe('pattern key', () => {
  it('explains each picking symbol a pattern uses, once', () => {
    expect(patternKey('BPPPbPPP')).toBe('T thumb on the root · p fingers pluck · t thumb on the next string');
  });
  it('needs no key for plain strum arrows', () => {
    expect(patternKey('D-DU-UDU')).toBe('');
  });
  it('explains a muted chuck', () => {
    expect(patternKey('D-XU-UXU')).toBe('× muted chuck');
  });
});
