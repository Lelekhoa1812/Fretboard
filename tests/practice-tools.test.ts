import { describe, expect, it } from 'vitest';
import { DEFAULTS, advance, cleanSettings, tempoFromTaps, type Position } from '@/lib/audio/metronome';
import { applyBackup, BACKUP_KEYS, describeBackup, makeBackup, readBackup } from '@/lib/backup';
import { answerFret, nextQuestion, noteQuestions, rightNote } from '@/lib/quiz/findnote';
import { readShare, shareQuery } from '@/lib/share';
import { CIRCLE, parentPlace, placeOf, signatureText } from '@/lib/theory/circle';
import { INSTRUMENTS, getTuning } from '@/lib/theory/instruments';
import { mod12 } from '@/lib/theory/notes';
import { initialState } from '@/components/state';

describe('metronome', () => {
  const run = (s: typeof DEFAULTS, clicks: number) => {
    let p: Position = { bar: 0, beat: 0, sub: 0 };
    const out: string[] = [];
    let time = 0;
    for (let i = 0; i < clicks; i++) {
      const a = advance(p, s);
      out.push(a.sound);
      time += a.wait;
      p = a.next;
      s = { ...s, bpm: a.bpm };
    }
    return { out, time, s };
  };
  it('accents the bar and keeps exact time', () => {
    const r = run({ ...DEFAULTS, bpm: 120 }, 8);
    expect(r.out).toEqual(['bar', 'beat', 'beat', 'beat', 'bar', 'beat', 'beat', 'beat']);
    expect(r.time).toBeCloseTo(4);
    expect(run({ ...DEFAULTS, bpm: 60, meter: '6/8', sub: 3 }, 6)).toMatchObject({ out: ['bar', 'light', 'light', 'beat', 'light', 'light'] });
    expect(run({ ...DEFAULTS, bpm: 60, meter: '7/8' }, 7).out).toEqual(['bar', 'light', 'beat', 'light', 'beat', 'light', 'light']);
  });
  it('speeds up every few bars and stops at the target', () => {
    const s = { ...DEFAULTS, bpm: 100, trainer: true, step: 8, bars: 2, target: 112 };
    expect(run(s, 7).s.bpm).toBe(100);
    expect(run(s, 8).s.bpm).toBe(108);
    expect(run(s, 64).s.bpm).toBe(112);
    // A target below the tempo never slows it down.
    expect(run({ ...s, target: 90 }, 64).s.bpm).toBe(100);
  });
  it('reads a tempo from taps and forgets taps before a pause', () => {
    expect(tempoFromTaps([0])).toBeNull();
    expect(tempoFromTaps([0, 500, 1000, 1500])).toBe(120);
    expect(tempoFromTaps([0, 500, 9000, 10_000])).toBe(60);
    expect(tempoFromTaps([0, 500, 9000])).toBeNull();
  });
  it('puts bad settings right', () => {
    expect(cleanSettings({ bpm: 9999, meter: '9/16', sub: NaN, bars: 0 } as any)).toMatchObject({ bpm: 260, meter: '4/4', sub: 1, bars: 1 });
    expect(cleanSettings(null)).toEqual(DEFAULTS);
  });
});

describe('find the note', () => {
  it('has a true answer for every question on every instrument', () => {
    for (const inst of INSTRUMENTS) {
      const o = { instrument: inst.id, tuning: inst.tunings[0].id, frets: 12, accidentals: 'flats' as const, naturals: false };
      const all = noteQuestions(o);
      expect(new Set(all.map((q) => q.skill)).size).toBe(all.length);
      for (const q of all) {
        const f = answerFret(q, o);
        if (q.string === null) expect(rightNote(q, 60 + q.pc, null)).toBe(true);
        else {
          expect(rightNote(q, getTuning(inst.id, o.tuning).strings[q.string] + f!, q.string)).toBe(true);
          expect(f).toBeGreaterThan(0);
          expect(f).toBeLessThanOrEqual(inst.family === 'bowed' ? 7 : 11);
          expect(rightNote(q, q.pc + 60, q.string === 0 ? 1 : 0)).toBe(false);
        }
      }
      expect(noteQuestions({ ...o, naturals: true }).every((q) => [0, 2, 4, 5, 7, 9, 11].includes(q.pc))).toBe(true);
    }
  });
  it('asks a missed note more often, and never the same one twice running', () => {
    const all = noteQuestions({ instrument: 'guitar', tuning: 'standard', frets: 12, accidentals: 'flats', naturals: true });
    const now = 1e12;
    const m = { version: 1 as const, skills: Object.fromEntries(all.map((q, i) => [q.skill, { label: q.label, seen: 3, right: i ? 3 : 0, streak: i ? 3 : 0, lastAt: now, dueAt: i ? now + 1e9 : now - 1 }])) };
    let seed = 0;
    const picks = Array.from({ length: 2000 }, () => nextQuestion(all, m, null, () => ((seed = (seed * 9301 + 49297) % 233280) / 233280), now).skill);
    const share = (k: string) => picks.filter((p) => p === k).length;
    expect(share(all[0].skill)).toBeGreaterThan(4 * share(all[1].skill));
    for (let i = 0; i < 50; i++) expect(nextQuestion(all, m, all[0].skill, () => i / 50, now).skill).not.toBe(all[0].skill);
  });
});

describe('circle of fifths', () => {
  it('goes up a fifth each step, with the relative minor inside', () => {
    expect(CIRCLE.map((p) => p.major)).toEqual([0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5]);
    expect(CIRCLE.every((p) => p.minor === mod12(p.major + 9))).toBe(true);
  });
  it('knows signatures, places and the major key behind a mode', () => {
    expect([0, 1, 6, 9, 11].map((i) => signatureText(i, 'flats'))).toEqual(['no sharps or flats', '1 sharp', '6 flats', '3 flats', '1 flat']);
    expect(signatureText(6, 'sharps')).toBe('6 sharps');
    expect(placeOf(9, 'minor')).toEqual({ index: 0, ring: 'minor' });
    for (const [root, mode] of [[2, 'dorian'], [4, 'phrygian'], [5, 'lydian'], [7, 'mixolydian'], [9, 'minor'], [11, 'locrian']] as const) expect(parentPlace(root, mode), mode).toBe(0);
    expect(parentPlace(0, 'wholeTone')).toBeNull();
  });
});

describe('shared links', () => {
  const open = (patch: object) => readShare(`?${shareQuery({ ...initialState, ...patch })}`);
  it('opens what was shared, on the same instrument, tuning and capo', () => {
    expect(open({ rootPc: 2, chordQuality: 'maj7', voicingId: 'x-3-2-0-0-0', tuning: 'dropD@2' })).toMatchObject({ view: 'chords', instrument: 'guitar', tuning: 'dropD@2', rootPc: 2, chordQuality: 'maj7', voicingId: 'x-3-2-0-0-0' });
    expect(open({ view: 'scales', rootPc: 1, scaleType: 'dorian', range: [5, 9], instrument: 'violin' })).toMatchObject({ view: 'scales', instrument: 'violin', rootPc: 1, scaleType: 'dorian', range: [5, 9] });
    expect(open({ view: 'keys', rootPc: 10, keyScale: 'minor', instrument: 'piano' })).toMatchObject({ view: 'keys', keyScale: 'minor', rootPc: 10 });
    expect(open({ view: 'notes', notePcs: [0, 4], tapped: ['1:3'] })).toMatchObject({ view: 'notes', notePcs: [0, 4], tapped: ['1:3'] });
    expect(open({ coachNotes: [3, 7] })).toMatchObject({ view: 'notes', notePcs: [3, 7], coachNotes: null });
  });
  it('ignores what it does not know', () => {
    expect(readShare('')).toBeNull();
    expect(readShare('?show=chord&root=H')).toBeNull();
    expect(readShare('?utm_source=x')).toBeNull();
    const r = readShare('?show=chord&root=C&type=<script>&on=kazoo&shape=../../x&tuning=zzz&frets=9-2')!;
    expect(r).toMatchObject({ chordQuality: 'maj', voicingId: null, range: null });
    expect(r.instrument).toBeUndefined();
    expect(readShare('?show=chord&root=C&on=violin&tuning=standard@4')!.tuning).toBe('standard');
  });
});

describe('backup', () => {
  const store = (init: Record<string, string> = {}, room = Infinity) => {
    const m = new Map(Object.entries(init));
    return { m, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), setItem: (k: string, v: string) => { if (v.length > room) throw new Error('quota'); m.set(k, v); } };
  };
  const full = { 'fretboard.progress.v1': JSON.stringify({ minutes: { a: 30, b: 12 }, plan: { title: 'Week one' } }), 'fretboard.playground.mine': '[{}]', 'fretboard.welcomed': '1', 'fretboard.coach.sync.v1': 'private-device-key', other: 'x' };
  it('goes to another device and back without the private key', () => {
    const b = makeBackup(store(full));
    expect(JSON.stringify(b)).not.toContain('private-device-key');
    expect(Object.keys(b.data)).not.toContain('other');
    const r = readBackup(JSON.stringify(b));
    if ('error' in r) throw new Error(r.error);
    expect(describeBackup(r.backup)).toEqual(['42 minutes of practice', 'the plan “Week one”', '1 piece']);
    const there = store({ 'fretboard.mastery.v1': '{"old":1}', 'fretboard.coach.sync.v1': 'theirs' });
    expect(applyBackup(r.backup, there)).toBe(true);
    expect(there.getItem('fretboard.welcomed')).toBe('1');
    expect(there.getItem('fretboard.mastery.v1')).toBeNull();
    expect(there.getItem('fretboard.coach.sync.v1')).toBe('theirs');
  });
  it('refuses other files and damaged ones', () => {
    for (const t of ['', 'null', '{}', '[1]', '{"app":"fretboard","version":1,"data":{}}', '{"app":"fretboard","version":1,"data":{"fretboard.welcomed":5}}', '{"app":"fretboard","version":2,"data":{"fretboard.welcomed":"1"}}', '{"app":"fretboard","version":1,"data":{"fretboard.progress.v1":"{oops"}}'])
      expect('error' in readBackup(t), t).toBe(true);
    const sneaky = readBackup('{"app":"fretboard","version":1,"data":{"fretboard.welcomed":"1","evil":"x","fretboard.coach.sync.v1":"y"}}');
    expect('backup' in sneaky && Object.keys(sneaky.backup.data)).toEqual(['fretboard.welcomed']);
  });
  it('puts everything back when there is no room', () => {
    const s = store({ 'fretboard.welcomed': '1' }, 10);
    expect(applyBackup({ app: 'fretboard', version: 1, savedAt: '', data: { 'fretboard.progress.v1': '{"a":"long enough"}' } }, s)).toBe(false);
    expect([...s.m]).toEqual([['fretboard.welcomed', '1']]);
  });
  it('covers every key the app writes, or leaves it out on purpose', async () => {
    const { execSync } = await import('node:child_process');
    const found = new Set(execSync("grep -rhoE \"'fretboard\\.[a-zA-Z0-9.]+'\" lib components", { encoding: 'utf8' }).trim().split('\n').map((x) => x.slice(1, -1)));
    const left = [...found].filter((k) => !(BACKUP_KEYS as readonly string[]).includes(k)).sort();
    expect(left).toEqual(['fretboard.coach.pending.v1', 'fretboard.coach.sync.v1', 'fretboard.playground.incoming']);
  });
});
