import { describe, expect, it } from 'vitest';
import { coachStart, coachStep, stringLabels, type CoachMemory, type Heard } from '@/lib/audio/tunecoach';
import { tuneOrder, tuneStart, tuneStep, tuneTargets, type TuneProgress } from '@/lib/audio/tuner';
import { getTuning } from '@/lib/theory/instruments';
import { midiToHz, noteFromPc, noteLabel } from '@/lib/theory/notes';

const nameOf = (pc: number) => noteLabel(noteFromPc(pc, 'sharps'));

/** A player in front of the tuner: each call holds one sound for a while. */
function player(instrument: 'guitar' | 'violin', guided = true) {
  const strings = getTuning(instrument, 'standard').strings;
  const family = instrument === 'violin' ? 'bowed' : 'fretted';
  const targets = tuneTargets(strings, 440, family === 'bowed');
  const order = tuneOrder(strings, family === 'bowed');
  const names = stringLabels(strings, nameOf);
  let progress: TuneProgress = tuneStart(order, guided);
  let coach: CoachMemory = coachStart();
  let t = 0;
  const hold = (hz: number | null, ms: number, heard: Heard = hz === null ? 'silent' : 'clear') => {
    for (let end = t + ms; t < end; t += 100) {
      progress = tuneStep(progress, heard === 'clear' ? hz : null, t, targets, order);
      coach = coachStep(coach, { t, heard, progress, names, family, order });
    }
    return coach.tip;
  };
  /** Play string i this many cents off. */
  const play = (i: number, cents: number, ms = 900) => hold(midiToHz(strings[i] + cents / 100), ms);
  return { play, hold, progress: () => progress, coach: () => coach };
}

describe('the tuning coach', () => {
  it('asks for a pluck or a bow before it has heard anything', () => {
    expect(player('guitar').hold(null, 300).title).toBe('Pluck the low E string');
    expect(player('guitar', false).hold(null, 300).title).toBe('Pluck any string');
    expect(player('violin').hold(null, 300).title).toBe('Bow the A string');
  });

  it('says which way and how much', () => {
    expect(player('guitar').play(0, -200)).toMatchObject({ way: 'up', title: 'Too low: tighten it', detail: 'About 2 semitones flat.' });
    expect(player('guitar').play(0, -30)).toMatchObject({ way: 'up', title: 'A little low: tighten a bit' });
    expect(player('guitar').play(0, 10)).toMatchObject({ way: 'down', title: 'So close: a tiny turn down' });
    expect(player('guitar').play(0, 80).detail).toMatch(/below the note/);
    expect(player('guitar').play(0, 400)).toMatchObject({ mood: 'warn', title: 'Way too high: loosen it now' });
    expect(player('violin').play(2, -30).detail).toMatch(/fine tuner/);
    expect(player('violin').play(2, -90).detail).toMatch(/peg/);
  });

  it('notices a peg turned the wrong way, then the right way', () => {
    const p = player('guitar');
    p.play(0, -60);
    p.hold(null, 1500);
    expect(p.play(0, -100)).toMatchObject({ kind: 'wrong', mood: 'warn', title: 'Other way! Turn it back' });
    p.hold(null, 1500);
    expect(p.play(0, -40).detail).toMatch(/^Yes, that way\./);
  });

  it('notices going past the note', () => {
    const p = player('guitar');
    p.play(0, -50);
    p.hold(null, 800);
    expect(p.play(0, 30)).toMatchObject({ kind: 'passed', way: 'down' });
  });

  it('cheers a string in tune and names the next one', () => {
    const p = player('guitar');
    expect(p.play(0, 0, 400).title).toBe('Spot on. Hold it there');
    expect(p.play(0, 0, 700)).toMatchObject({ mood: 'good', title: 'Lovely, the low E string is in tune', detail: 'Now pluck the A string.' });
    expect(p.play(0, 0, 500).title).toMatch(/Lovely/);
    p.hold(null, 2500);
    expect(p.coach().tip.title).toBe('Pluck the A string');
  });

  it('moves you on once a ticked string has gone quiet, rather than asking for it again', () => {
    const p = player('guitar', false);
    p.play(0, 0, 1100);
    expect(p.hold(null, 2500)).toMatchObject({ title: 'Pluck the A string', detail: 'The low E string is done.' });
  });

  it('says when it is another string', () => {
    const p = player('guitar');
    expect(p.play(1, 0)).toMatchObject({ kind: 'other', title: 'That sounds like the A string', way: null });
  });

  it('celebrates the last string', () => {
    const p = player('violin');
    for (const i of [2, 1, 0, 3]) {
      p.hold(null, 700);
      const strings = [-3.91, -1.955, 0, 1.955];
      p.play(i, strings[i], 1400);
    }
    expect(p.coach().tip.title).toBe('All in tune. Lovely work!');
  });

  it('helps when it cannot hear a clear note', () => {
    expect(player('guitar').hold(null, 1600, 'quiet').title).toBe('I can only just hear you');
    expect(player('guitar').hold(null, 1800, 'unclear').title).toBe('Let one string ring on its own');
    const p = player('guitar');
    p.play(0, -30);
    expect(p.hold(null, 2500)).toMatchObject({ kind: 'again', title: 'Pluck it again', detail: 'Last time it was 30 cents flat.' });
  });

  it('does not complain about a note that is only fading away', () => {
    const p = player('guitar');
    p.play(0, -30);
    expect(p.hold(null, 1400, 'quiet').kind).toBe('turn');
    expect(p.hold(null, 1000, 'unclear').kind).toBe('again');
  });

  it('tells the two E strings of a guitar apart', () => {
    expect(stringLabels(getTuning('guitar', 'standard').strings, nameOf)).toEqual(['low E', 'A', 'D', 'G', 'B', 'high E']);
  });
});
