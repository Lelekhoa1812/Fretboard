import { describe, expect, it } from 'vitest';
import { addReading, intonation, intonationText, segments, TRACE_MS, type Reading } from '@/lib/audio/trace';

const at = (t: number, cents = 0, midi = 69): Reading => ({ t, cents, midi });

describe('pitch trace', () => {
  it('forgets readings older than the trace', () => {
    expect(addReading([at(0), at(500)], at(TRACE_MS + 200), TRACE_MS + 200).map((r) => r.t)).toEqual([500, TRACE_MS + 200]);
    expect(addReading([at(0)], null, TRACE_MS + 1)).toEqual([]);
  });
  it('breaks the line at a silence or a new note', () => {
    expect(segments([at(0), at(90), at(600), at(690, 0, 71)]).map((s) => s.length)).toEqual([2, 1, 1]);
  });
  it('says how the pitch has held, once there is enough', () => {
    expect(intonation([at(0, 30)])).toBeNull();
    const flat = Array.from({ length: 10 }, (_, i) => at(i * 90, i < 3 ? 0 : -12));
    expect(intonation(flat)).toEqual({ cents: -12, inTune: 30 });
    expect(intonationText(intonation(flat))).toBe('Usually 12 cents flat; within 5 cents 30% of the time.');
    expect(intonationText(null)).toContain('Play a few notes');
  });
});
