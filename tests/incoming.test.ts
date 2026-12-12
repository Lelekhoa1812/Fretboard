import { describe, expect, it } from 'vitest';
import { PIECES } from '@/lib/playground/pieces';
import { readIncoming } from '@/lib/playground/score';

describe('a piece sent to the Playground', () => {
  const score = PIECES[0].score;
  it('carries the instrument to learn it on', () => {
    expect(readIncoming({ score, instrument: 'violin' })).toEqual({ score, instrument: 'violin' });
    expect(readIncoming({ score })).toEqual({ score, instrument: undefined });
  });
  it('still reads a bare score, as sent before', () => {
    expect(readIncoming(score)).toEqual({ score });
  });
  it('ignores anything else', () => {
    expect(readIncoming(null)).toBeNull();
    expect(readIncoming({ score: { title: 'x' } })).toBeNull();
    expect(readIncoming({ score, instrument: 7 })).toEqual({ score, instrument: undefined });
  });
});
