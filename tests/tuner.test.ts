import { describe, expect, it } from 'vitest';
import { autoString, dialAngle, inFifths, offBy, readString, referencePair, tuneOrder, tuneStep, tuneStart, tuneTargets, type TuneProgress } from '@/lib/audio/tuner';
import { INSTRUMENTS, getTuning } from '@/lib/theory/instruments';
import { midiToHz } from '@/lib/theory/notes';

const guitar = getTuning('guitar', 'standard').strings;
const violin = getTuning('violin', 'standard').strings;
const cello = getTuning('cello', 'standard').strings;
const at = (midi: number, cents = 0, a4 = 440) => midiToHz(midi + cents / 100, a4);

describe('reading a string against its own target', () => {
  it('does not call a low E tuned down to D in tune', () => {
    const t = tuneTargets(guitar, 440, false);
    expect(readString(at(38), t, 0)).toMatchObject({ index: 0, cents: -200, state: 'low' });
    // Left to work out the string itself, it is still measured against E, not against the D it sounds.
    expect(readString(at(38), t, null)).toMatchObject({ index: 0, cents: -200, state: 'low' });
  });

  it('is in tune within five cents, at any reference pitch', () => {
    for (const a4 of [415, 440, 466]) {
      const t = tuneTargets(guitar, a4, false);
      expect(readString(at(45, 5, a4), t, 1).state).toBe('in');
      expect(readString(at(45, -5, a4), t, 1).state).toBe('in');
      expect(readString(at(45, 7, a4), t, 1).state).toBe('high');
    }
  });

  it('names the string it sounds like when the chosen one is far away', () => {
    const t = tuneTargets(guitar, 440, false);
    expect(readString(at(45, 10), t, 0).soundsLike).toBe(1);
    expect(readString(at(40, -60), t, 0).soundsLike).toBeNull(); // only flat
    expect(readString(at(45), t, null).soundsLike).toBeNull();
  });
});

describe('the dial', () => {
  it('points straight up in tune, flat to the left and sharp to the right', () => {
    expect(dialAngle(0)).toBe(0);
    expect(dialAngle(-20)).toBeLessThan(0);
    expect(dialAngle(20)).toBeGreaterThan(0);
  });

  it('gives the in-tune zone room to be seen, and stops at the ends', () => {
    expect(dialAngle(5)).toBeGreaterThan(20);
    expect(dialAngle(50)).toBe(80);
    expect(dialAngle(-900)).toBe(-80);
  });
});

describe('working out which string is played', () => {
  const t = tuneTargets(guitar, 440, false);

  it('stays with the string being turned, past the halfway point to its neighbour', () => {
    expect(autoString(at(40, 270), t, 0)).toBe(0);
    expect(autoString(at(40, 270), t, null)).toBe(1);
  });

  it('moves for a note at another string, or far from the last one', () => {
    expect(autoString(at(45, 10), t, 0)).toBe(1);
    expect(autoString(at(59, 80), t, 0)).toBe(4);
  });
});

describe('bowed strings are tuned from A in pure fifths', () => {
  it('starts on A and works outwards', () => {
    expect(tuneOrder(violin, true).map((i) => violin[i])).toEqual([69, 62, 55, 76]);
    expect(tuneOrder(cello, true).map((i) => cello[i])).toEqual([57, 50, 43, 36]);
    expect(tuneOrder(guitar, false)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('puts each string a 3:2 fifth from its neighbour, with A at the reference', () => {
    const t = tuneTargets(violin, 440, true);
    expect(t[2].hz).toBeCloseTo(440, 6);
    expect(t[1].hz).toBeCloseTo((440 * 2) / 3, 6);
    expect(t[0].hz).toBeCloseTo((440 * 4) / 9, 6);
    expect(t[3].hz).toBeCloseTo(660, 6);
    const c = tuneTargets(cello, 442, true);
    expect(c[3].hz).toBeCloseTo(221, 6);
    expect(c[0].hz).toBeCloseTo(221 * (2 / 3) ** 3, 6);
  });

  it('keeps equal temperament when asked, or when the tuning is not all fifths', () => {
    expect(tuneTargets(violin, 440, false)[0].cents).toBe(0);
    const cross = getTuning('violin', 'crossA').strings;
    expect(inFifths(cross)).toBe(false);
    expect(tuneTargets(cross, 440, true).every((s) => s.cents === 0)).toBe(true);
    expect(tuneOrder(cross, true)).toEqual([0, 1, 2, 3]);
  });

  it('sounds a string with the neighbour already tuned', () => {
    const names = (i: number) => referencePair(violin, i).map((k) => violin[k]);
    expect(names(2)).toEqual([69]);
    expect(names(1)).toEqual([62, 69]);
    expect(names(0)).toEqual([55, 62]);
    expect(names(3)).toEqual([69, 76]);
  });
});

describe('how far off', () => {
  it('gives a large miss in semitones', () => {
    expect(offBy(-12)).toBe('12 cents flat');
    expect(offBy(203)).toBe('2 semitones sharp');
    expect(offBy(0)).toBe('0 cents');
  });
});

describe('ticking strings off', () => {
  const t = tuneTargets(violin, 440, true);
  const order = tuneOrder(violin, true);
  const feed = (s: TuneProgress, hz: number | null, from: number, to: number) => {
    for (let ms = from; ms <= to; ms += 100) s = tuneStep(s, hz, ms, t, order);
    return s;
  };

  it('needs a held note, then moves to the next string in order', () => {
    let s = tuneStart(order, true);
    expect(s.picked).toBe(2);
    s = feed(s, t[2].hz, 0, 500);
    expect(s.done).toEqual([]);
    s = feed(s, t[2].hz, 600, 900);
    expect(s).toMatchObject({ done: [2], picked: 1 });
  });

  it('forgives a short gap but not a long silence', () => {
    let s = feed(tuneStart(order, true), t[2].hz, 0, 400);
    s = feed(s, null, 500, 600);
    expect(feed(s, t[2].hz, 700, 900).done).toEqual([2]);
    s = feed(feed(tuneStart(order, true), t[2].hz, 0, 400), null, 500, 1500);
    expect(feed(s, t[2].hz, 1600, 2000).done).toEqual([]);
  });

  it('does not judge the next string by the one still ringing', () => {
    let s = feed(tuneStart(order, true), t[2].hz, 0, 900);
    s = feed(s, t[2].hz, 1000, 2500);
    expect(s).toMatchObject({ done: [2], picked: 1, reading: null });
    expect(feed(s, t[1].hz, 2600, 2700).reading).toMatchObject({ index: 1, state: 'in' });
  });

  it('unticks a string that has since gone out', () => {
    let s = feed(tuneStart(order, false), t[0].hz, 0, 900);
    expect(s).toMatchObject({ done: [0], picked: null });
    expect(feed(s, at(55, -40), 1000, 2000).done).toEqual([]);
  });

  it('covers every string of every strung instrument and tuning', () => {
    for (const inst of INSTRUMENTS.filter((i) => i.family !== 'keyboard'))
      for (const tuning of inst.tunings) {
        const bowed = inst.family === 'bowed';
        const targets = tuneTargets(tuning.strings, 440, bowed);
        const o = tuneOrder(tuning.strings, bowed);
        let s = tuneStart(o, true);
        for (let n = 0, ms = 0; n < o.length; n++) {
          const i = s.picked!;
          for (let k = 0; k < 10; k++, ms += 100) s = tuneStep(s, targets[i].hz, ms, targets, o);
          ms += 100;
        }
        expect([...s.done].sort((a, b) => a - b), `${inst.id} ${tuning.id}`).toEqual(tuning.strings.map((_, i) => i));
      }
  });
});
