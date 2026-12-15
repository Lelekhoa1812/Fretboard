import { describe, expect, it } from 'vitest';
import { BargeIn, Endpointer, isBackchannel } from '@/lib/voice/endpoint';
import { speakable, takeSentences } from '@/lib/voice/speakable';
import { downsample, encodeWav } from '@/lib/voice/wav';

const frames = (rms: number, ms: number) => Array.from({ length: Math.round(ms / 32) }, () => rms);
const feed = (e: Endpointer, seq: number[]) => seq.map((r) => e.push(r)).filter(Boolean);

describe('endpointer', () => {
  it('starts after 120 ms of speech and ends after the silence window', () => {
    const e = new Endpointer();
    const ev = feed(e, [...frames(0.004, 500), ...frames(0.05, 2000), ...frames(0.004, 1000)]);
    expect(ev[0]).toMatchObject({ type: 'start' });
    expect(ev[1]).toMatchObject({ type: 'end' });
    expect((ev[1] as { speechMs: number }).speechMs).toBeGreaterThan(1900);
  });
  it('waits longer after a short utterance, so a pause mid-question does not cut it off', () => {
    const e = new Endpointer();
    const ev = feed(e, [...frames(0.004, 300), ...frames(0.05, 600), ...frames(0.004, 1000), ...frames(0.05, 600), ...frames(0.004, 1500)]);
    expect(ev.map((x) => x!.type)).toEqual(['start', 'end']);
  });
  it('drops a blip and ignores quiet room noise', () => {
    const e = new Endpointer();
    expect(feed(e, frames(0.005, 3000))).toEqual([]);
    const ev = feed(e, [...frames(0.05, 160), ...frames(0.004, 1500)]);
    expect(ev.map((x) => x!.type)).toEqual(['start', 'drop']);
  });
  it('raises its threshold in a noisy room, from quiet frames only', () => {
    const e = new Endpointer();
    feed(e, frames(0.007, 4000));
    expect(e.threshold()).toBeGreaterThan(0.013);
    const before = e.noiseFloor;
    feed(e, frames(0.2, 2000)); // speech does not teach the floor
    expect(e.noiseFloor).toBeCloseTo(before, 5);
  });
  it('ends a turn that runs past the maximum', () => {
    const e = new Endpointer();
    const ev = feed(e, frames(0.05, 31_000));
    expect(ev[1]).toMatchObject({ type: 'end' });
    expect((ev[1] as { turnMs: number }).turnMs).toBeLessThanOrEqual(30_050);
  });
});

describe('barge-in', () => {
  it('ignores the first second, then ducks at 250 ms and confirms at 500 ms (headphones: no echo)', () => {
    const b = new BargeIn();
    b.speakingStarted();
    expect(frames(0.004, 900).map((r) => b.push(r, 0.01)).filter(Boolean)).toEqual([]);
    const out = [...frames(0.004, 200), ...frames(0.05, 600)].map((r) => b.push(r, 0.01)).filter(Boolean);
    expect(out).toEqual(['duck', 'confirm']);
  });
  it('clears a duck when the sound stops early (a cough)', () => {
    const b = new BargeIn();
    b.speakingStarted();
    frames(0.004, 1100).forEach((r) => b.push(r, 0.01));
    const out = [...frames(0.05, 300), ...frames(0.004, 200)].map((r) => b.push(r, 0.01)).filter(Boolean);
    expect(out).toEqual(['duck', 'clear']);
  });

  it('does not mistake the coach\'s own voice through the speakers for the user', () => {
    const b = new BargeIn();
    b.speakingStarted();
    // Speaker echo at 0.04 during the first second, then the same echo continues.
    expect([...frames(0.04, 1000), ...frames(0.04, 3000)].map((r) => b.push(r, 0.01)).filter(Boolean)).toEqual([]);
    expect(b.echoLevel).toBeGreaterThan(0.035);
    // The user talking over it, clearly louder.
    expect(frames(0.12, 600).map((r) => b.push(r, 0.01)).filter(Boolean)).toEqual(['duck', 'confirm']);
  });
});

describe('backchannel', () => {
  it.each([['', true], ['(coughs)', true], ['mm-hm', true], ['okay yeah', true], ['wait what about B flat?', false], ['show me the A minor scale', false], ['yes?', false]])(
    '%s → %s',
    (t, want) => expect(isBackchannel(t)).toBe(want),
  );
});

describe('speakable', () => {
  it('reads accidentals, chord symbols, fret patterns and Roman numerals', () => {
    expect(speakable('Play **B♭maj7** then F#m7.')).toBe('Play B flat major seven then F sharp minor seven.');
    expect(speakable('Try x32010 for C.')).toBe('Try frets muted, 3, 2, 0, 1, 0 for C.');
    expect(speakable('A ii–V–I in C: Dm7 – G7 – Cmaj7')).toContain('two, five, one');
    expect(speakable('- Root: C\n- Third: E♭')).toBe('Root: C Third: E flat');
    expect(speakable('In 2024 it changed')).toBe('In 2024 it changed');
    expect(speakable('Bdim and Csus4 and Eaug')).toBe('B diminished and C suspended 4 and E augmented');
  });
  it('says the note A as "ay" where it cannot be the article, so "the A string" is not read "the a string"', () => {
    expect(speakable('Tune the A string first, then open A against the D string.')).toBe('Tune the Ay string first, then open Ay against the D string.');
    expect(speakable('Play A minor then A sharp.')).toBe('Play Ay minor then Ay sharp.');
    // An article stays an article.
    expect(speakable('A string is a thin wire. Use a good bow.')).toBe('A string is a thin wire. Use a good bow.');
  });
  it('keeps plain words such as "be" and "Bb" apart', () => {
    expect(speakable('It can be Bb or B♭.')).toBe('It can be B flat or B flat.');
  });
});

describe('sentence chunking for streaming speech', () => {
  it('holds back the unfinished sentence until the stream ends', () => {
    const a = takeSentences('C major has no sharps. Its relative minor is A');
    expect(a.chunks).toEqual(['C major has no sharps.']);
    expect(a.rest).toBe(' Its relative minor is A');
    expect(takeSentences(a.rest, true).chunks).toEqual(['Its relative minor is A']);
  });
  it('splits a long sentence at clause breaks', () => {
    const long = 'The notes are C, E, G and B; ' + 'this is a long sentence that keeps going with more words, '.repeat(4) + 'and ends here.';
    const { chunks } = takeSentences(long, true);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
  });
});

describe('wav', () => {
  it('downsamples 48 kHz to 16 kHz and writes a valid header', () => {
    const x = new Float32Array(48000).fill(0.5);
    const d = downsample(x, 48000);
    expect(d.length).toBe(16000);
    const w = encodeWav(d);
    expect(new TextDecoder().decode(w.subarray(0, 4))).toBe('RIFF');
    expect(w.length).toBe(44 + 32000);
    expect(new DataView(w.buffer).getUint32(24, true)).toBe(16000);
  });
});
