import { describe, expect, it } from 'vitest';
import { milestones, type ProgressData } from '@/lib/progress/store';
import { planExample } from '@/components/practice/PracticePanel';

const empty = (events: ProgressData['events'] = []): ProgressData => ({ version: 1, level: null, minutes: {}, events, plan: null }) as unknown as ProgressData;

describe('practice milestones follow the instrument', () => {
  it('asks guitar, ukulele and piano players to have chords named', () => {
    for (const inst of ['guitar', 'ukulele', 'piano']) expect(milestones(empty(), inst).some((m) => m.id === 'heard')).toBe(true);
  });

  it('asks bass and bowed players to tune every open string instead', () => {
    const tuned = [
      { type: 'tuned' as const, note: 'G', t: 1 },
      { type: 'tuned' as const, note: 'D', t: 2 },
      { type: 'tuned' as const, note: 'C', t: 3 }, // not an open string on a violin
    ];
    const violin = milestones(empty(tuned), 'violin');
    expect(violin.some((m) => m.id === 'heard')).toBe(false);
    const t = violin.find((m) => m.id === 'tuned')!;
    expect(t.progress).toEqual([2, 4]);
    expect(t.detail).toMatch(/4 open strings/);
    expect(milestones(empty(), 'bass5').find((m) => m.id === 'tuned')!.progress).toEqual([0, 5]);
  });
});

describe('the plan example suits the instrument', () => {
  it('names something each instrument practises', () => {
    expect(planExample('guitar')).toMatch(/open chords/);
    expect(planExample('violin')).toMatch(/bowing/);
    expect(planExample('bass4')).toMatch(/bass lines/);
    expect(planExample('piano')).toMatch(/hands together/);
    expect(planExample('violin')).not.toMatch(/triad inversions/);
  });
});

describe('lesson steps keep fretting fingers to 1–4', () => {
  it('finds a fret number written as a finger', async () => {
    const { badFinger } = await import('@/lib/agent/tools');
    expect(badFinger('open A, finger 2 for B, finger 3 for C, finger 5 for D.')).toBe('finger 5');
    expect(badFinger('Use your 5th finger')).toBe('5th finger');
    expect(badFinger('fingers 1, 2 and 6')).toBe('fingers 1, 2 and 6');
    expect(badFinger('Fret 5 with finger 4, then fret 7 with finger 1.')).toBeNull();
    expect(badFinger('Play fret 5 on the A string.')).toBeNull();
  });
});

describe('starter pieces opened in Write and record', () => {
  it('names the instrument without nested brackets', async () => {
    const { PIECES, pieceFor, pieceOn } = await import('@/lib/playground/pieces');
    const ode = PIECES.find((p) => p.id === 'ode-to-joy')!;
    const on = pieceOn(ode, 'bass4');
    expect(pieceFor({ ...on.score, title: on.title }, 'bass4').title).toBe('Ode to Joy (4-string bass)');
    const g = pieceOn(ode, 'guitar');
    const s = pieceFor({ ...g.score, title: g.title }, 'guitar');
    expect(s.title).toBe('Ode to Joy (guitar)');
    expect(s.tracks[0].instrument).toBe('guitar');
  });
});
