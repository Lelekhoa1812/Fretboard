import { describe, expect, it } from 'vitest';
import { GROOVES, GROOVE_BY_ID, METERS, checkPattern, countLabels, describePattern, stepTimes, voiceStroke } from '@/lib/theory/rhythm';
import { STYLES, realiseNumeral } from '@/lib/theory/styles';
import { LEVELS, UNITS, nextLevel, quizLevelFor, unitsFor } from '@/lib/lessons/curriculum';
import { QUIZ_TOPICS } from '@/lib/quiz/generate';
import { SCALE_BY_ID } from '@/lib/theory/scales';
import { QUALITY_BY_ID, parseChordSymbol } from '@/lib/theory/chords';
import { parseNote, rootChoices } from '@/lib/theory/notes';
import { buildTools } from '@/lib/agent/tools';
import { workspaceSchema } from '@/lib/agent/context';

const exec = (t: any, input: any) => t.execute(input, { toolCallId: 't', messages: [] });
const ws = workspaceSchema.parse({ instrument: 'guitar' });
const sym = (n: string, k: string) => realiseNumeral(n, parseNote(k)!)?.symbol;

describe('groove library', () => {
  it('every groove is one valid bar of its meter', () => {
    for (const g of GROOVES) {
      expect(checkPattern(g.pattern, g.meter, g.perBeat), g.id).toBeNull();
      expect(g.bpm[0]).toBeLessThan(g.bpm[1]);
    }
    expect(new Set(GROOVES.map((g) => g.id)).size).toBe(GROOVES.length);
  });

  it('rejects patterns that do not fit', () => {
    expect(checkPattern('D-DU', '4/4', 2)).toMatch(/8 steps/);
    expect(checkPattern('D-DU-UDQ', '4/4', 2)).toMatch(/Unknown/);
    expect(checkPattern('--------', '4/4', 2)).toMatch(/no strokes/);
    expect(checkPattern('D-DU', '6/8', 2)).toMatch(/threes/);
  });

  it('counts bars the way teachers say them', () => {
    expect(countLabels('4/4', 2)).toEqual(['1', '&', '2', '&', '3', '&', '4', '&']);
    expect(countLabels('4/4', 4).slice(0, 4)).toEqual(['1', 'e', '&', 'a']);
    expect(countLabels('6/8', 3)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('describes a pattern the way it is counted', () => {
    expect(describePattern('D-DU-UDU', '4/4', 2)).toBe('1 down, 2 down, & up, & up, 4 down, & up');
    expect(describePattern('--S---S-', '4/4', 2)).toBe('2 short chop, 4 short chop');
  });

  it('times steps evenly, with swing delaying the off-beats', () => {
    const straight = stepTimes('4/4', 2, 120);
    expect(straight[1]).toBeCloseTo(0.25);
    const swung = stepTimes('4/4', 2, 120, 0.67);
    expect(swung[0]).toBe(0);
    expect(swung[1]).toBeCloseTo(0.335, 3);
    expect(swung[2]).toBeCloseTo(0.5);
    expect(stepTimes('4/4', 4, 60)[4]).toBeCloseTo(1);
  });

  it('voices strokes on the right strings', () => {
    const chord = [43, 47, 50, 55, 59, 67]; // G major, low to high
    expect(voiceStroke('D', chord)!.midis).toEqual(chord);
    expect(voiceStroke('U', chord)!.dir).toBe('up');
    expect(voiceStroke('U', chord)!.midis[0]).toBeGreaterThan(43);
    expect(voiceStroke('B', chord)!.midis).toEqual([43]);
    expect(voiceStroke('b', chord)!.midis).toEqual([47]);
    expect(voiceStroke('X', chord)!.duration).toBeLessThan(0.05);
    expect(voiceStroke('-', chord)).toBeNull();
    expect(voiceStroke('D', [])).toBeNull();
  });
});

describe('style library', () => {
  it('realises Roman numerals in any key, spelled for the key', () => {
    expect(['I7', 'IV7', 'V7'].map((n) => sym(n, 'A'))).toEqual(['A7', 'D7', 'E7']);
    expect(sym('bVII', 'D')).toBe('C');
    expect(sym('ii7', 'Bb')).toBe('Cm7');
    expect(sym('vii°', 'C')).toBe('Bdim');
    expect(sym('iiø7', 'C')).toBe('Dm7b5');
    expect(['i', 'iv', 'v'].map((n) => sym(n, 'A'))).toEqual(['Am', 'Dm', 'Em']);
    expect(sym('bIII', 'E')).toBe('G');
    expect(sym('bVI7', 'F#')).toBe('D7');
    expect(sym('I5', 'E')).toBe('E5');
    expect(sym('vi5', 'C')).toBe('A5');
    expect(sym('Imaj7', 'Eb')).toBe('Ebmaj7');
    expect(sym('II7', 'G')).toBe('A7');
    expect(sym('xyz', 'C')).toBeUndefined();
  });

  it('every style progression realises in all keys, and every reference exists', () => {
    for (const st of STYLES) {
      for (const k of [...rootChoices('flats'), ...rootChoices('sharps')]) {
        for (const p of st.progressions) for (const n of p.numerals) expect(realiseNumeral(n, k), `${st.id} ${n} in ${k.letter}${k.acc}`).not.toBeNull();
        for (const s of st.scales) if (s.on) expect(realiseNumeral(s.on, k)).not.toBeNull();
      }
      for (const s of st.scales) expect(SCALE_BY_ID.has(s.scale), `${st.id} scale ${s.scale}`).toBe(true);
      for (const c of st.colours) expect(QUALITY_BY_ID.has(c), `${st.id} colour ${c}`).toBe(true);
      for (const g of st.grooves) expect(GROOVE_BY_ID.has(g), `${st.id} groove ${g}`).toBe(true);
      for (const l of LEVELS) expect(st.practice[l]).toBeTruthy();
    }
  });
});

describe('curriculum', () => {
  it('has units at every level for every instrument family, with valid references', () => {
    for (const inst of ['guitar', 'bass4', 'ukulele', 'violin', 'cello', 'piano']) for (const l of LEVELS) expect(unitsFor(l, inst).length, `${inst} ${l}`).toBeGreaterThanOrEqual(4);
    // A violinist or pianist is not taught to strum, barre or bend.
    for (const inst of ['violin', 'piano'])
      for (const l of LEVELS) expect(unitsFor(l, inst).map((u) => u.title).join(' '), `${inst} ${l}`).not.toMatch(/strum|barre|pentatonic box|drop-2|fret 5|palm mut|bends/i);
    expect(unitsFor('beginner', 'violin')[0].id).toBe('b1-bow');
    expect(unitsFor('beginner', 'piano')[0].id).toBe('b1-keys');
    for (const u of UNITS) {
      if (u.groove) expect(GROOVE_BY_ID.has(u.groove), u.id).toBe(true);
      if (u.quiz) expect(QUIZ_TOPICS).toContain(u.quiz);
    }
    expect(unitsFor('intermediate', 'bass4').some((u) => u.id === 'i1-barre')).toBe(false);
    expect(nextLevel('advanced')).toBe('expert');
    expect(nextLevel('expert')).toBeNull();
    expect(quizLevelFor('expert')).toBe('hard');
    expect(quizLevelFor(undefined)).toBe('easy');
  });
});

describe('teaching tools', () => {
  it('style_guide realises progressions and scales in the requested key', async () => {
    const out = await exec(buildTools(ws).style_guide, { style: 'blues', key: 'A' });
    expect(out.progressions[0].chords.slice(0, 5)).toEqual(['A7', 'A7', 'A7', 'A7', 'D7']);
    expect(out.scales[0]).toMatchObject({ root: 'A', scale: 'pentatonicMinor' });
    expect(out.grooves[0].id).toBe('blues-shuffle');
    const jazz = await exec(buildTools(ws).style_guide, { style: 'jazz', key: 'C' });
    expect(jazz.scales.find((s: any) => s.scale === 'dorian').root).toBe('D');
    expect(await exec(buildTools(ws).style_guide, { style: 'blues', key: 'H' })).toHaveProperty('error');
  });

  it('style_guide adds the practice step for the user level', async () => {
    const out = await exec(buildTools(workspaceSchema.parse({ practice: { level: 'expert' } })).style_guide, { style: 'funk' });
    expect(out.forThisUser).toMatch(/bass line/);
  });

  it('show_rhythm returns a library groove or a checked custom pattern', async () => {
    const t = buildTools(ws).show_rhythm;
    const lib = await exec(t, { groove: 'folk-strum', chords: ['G', 'D', 'Em', 'C'] });
    expect(lib.rhythm).toMatchObject({ pattern: 'D-DU-UDU', meter: '4/4', chords: ['G', 'D', 'Em', 'C'] });
    expect(await exec(t, { pattern: 'D-DU', meter: '4/4', perBeat: 2 })).toHaveProperty('error');
    expect(await exec(t, { pattern: 'DXUXDXUX', meter: '4/4', perBeat: 2 })).toHaveProperty('applied', true);
    expect(await exec(t, { groove: 'eighths', chords: ['Hm'] })).toHaveProperty('error');
    expect(await exec(t, {})).toHaveProperty('error');
  });

  it('show_progression takes its bar length and tempo from a groove', async () => {
    const out = await exec(buildTools(ws).show_progression, { title: 'Waltz', chords: ['G', 'C', 'D'], groove: 'waltz' });
    expect(out.progression).toMatchObject({ groove: 'waltz', beatsPerChord: METERS['3/4'].beats });
  });

  it('lesson_path filters units by instrument and previews the next level', async () => {
    const out = await exec(buildTools(workspaceSchema.parse({ instrument: 'bass4' })).lesson_path, { level: 'beginner' });
    expect(out.units.some((u: any) => u.id === 'b2-roots')).toBe(true);
    expect(out.units.some((u: any) => u.id === 'b2-first-chords')).toBe(false);
    expect(out.next.level).toBe('intermediate');
    const done = await exec(buildTools(workspaceSchema.parse({ practice: { lessons: ['b1-neck', 'b2-first-chords'] } })).lesson_path, { level: 'beginner' });
    expect(done.units[0].finished).toBe(true);
    expect(done.nextUnit).toBe('b3-strumming');
  });

  it('start_lesson rejects unreadable chords, notes and scales without a root', async () => {
    const t = buildTools(ws).start_lesson;
    const base = { title: 'First chords', level: 'beginner', objective: 'Play G and C', minutes: 10 };
    const ok = await exec(t, { ...base, steps: [{ title: 'G', text: 'Play G.', show: { chord: 'G' } }, { title: 'Strum', text: 'Strum it.', groove: 'quarters', chords: ['G', 'C'], check: 'neck_notes' }] });
    expect(ok).toMatchObject({ applied: true, steps: 2 });
    const bad = await exec(t, { ...base, steps: [{ title: 'x', text: 'x', show: { chord: 'Q7' } }, { title: 'y', text: 'y', show: { scale: 'major' } }] });
    expect(bad.error).toMatch(/step 1.*step 2/);
  });

  it('the workspace accepts the expert level and an open lesson step', () => {
    const w = workspaceSchema.parse({ practice: { level: 'expert' }, lesson: 'x'.repeat(400) });
    expect(w.practice?.level).toBe('expert');
    expect(w.lesson).toHaveLength(160);
  });
});

describe('ear training', () => {
  it('interval questions play the notes they ask about', async () => {
    const { generateQuiz, seeded, EAR_INTERVALS } = await import('@/lib/quiz/generate');
    for (let seed = 1; seed <= 40; seed++)
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const q = generateQuiz({ topic: 'ear_intervals', level, count: 5, rng: seeded(seed) });
        for (const it of q.items) {
          const [a, b] = it.audio!.midis;
          expect(EAR_INTERVALS[Math.abs(b - a)].name).toBe(it.answer);
          if (level === 'easy') expect(it.audio!.style).toBe('up');
          expect(it.options).toContain(it.answer);
        }
      }
  });

  it('chord questions play the chord they name', async () => {
    const { generateQuiz, seeded } = await import('@/lib/quiz/generate');
    const { CHORD_QUALITIES } = await import('@/lib/theory/chords');
    const { parseInterval } = await import('@/lib/theory/notes');
    for (let seed = 1; seed <= 40; seed++) {
      const q = generateQuiz({ topic: 'ear_chords', level: 'hard', count: 5, rng: seeded(seed) });
      for (const it of q.items) {
        const quality = CHORD_QUALITIES.find((c) => c.name === it.answer)!;
        const m = it.audio!.midis;
        expect(m.map((x) => x - m[0])).toEqual(quality.formula.map((t) => parseInterval(t).semitones));
      }
    }
  });

  it('mixed quizzes stay silent', async () => {
    const { generateQuiz, seeded } = await import('@/lib/quiz/generate');
    for (let seed = 1; seed <= 20; seed++) expect(generateQuiz({ topic: 'mixed', count: 8, rng: seeded(seed) }).items.every((it) => !it.audio)).toBe(true);
  });
});

describe('handouts', () => {
  it('a lesson handout writes out fingerings, scales and counts, and escapes text', async () => {
    const { lessonHandout } = await import('@/lib/lessons/handout');
    const html = lessonHandout({
      title: 'Blues <basics>',
      level: 'beginner',
      objective: 'Play a shuffle',
      minutes: 15,
      steps: [
        { title: 'E7', text: 'Play E7.', show: { chord: 'E7' } },
        { title: 'Scale', text: 'Box 1.', show: { root: 'A', scale: 'pentatonicMinor' } },
        { title: 'Shuffle', text: 'Swing it.', groove: 'blues-shuffle', chords: ['A7', 'D7'], check: 'ear_chords' },
      ],
    });
    expect(html).toContain('Blues &lt;basics&gt;');
    expect(html).toMatch(/E7: 0 2 0 1 0 0|E7: 0 2 2 1 3 0/);
    expect(html).toContain('A, C, D, E, G'.split(', ')[1]);
    expect(html).toContain('Count: 1 down, let up');
    expect(html).toContain('Practice checklist');
    expect(html).not.toContain('<script');
  });

  it('a plan handout lists every day and item', async () => {
    const { planHandout } = await import('@/lib/lessons/handout');
    const html = planHandout({ title: 'Week', goal: 'Barre chords', minutesPerDay: 20, days: [{ label: 'Day 1', focus: 'F', items: [{ title: 'F barre', minutes: 10, show: { chord: 'F' } }] }] });
    expect(html).toContain('Day 1');
    expect(html).toContain('F barre');
    expect(html).toMatch(/F: 1 3 3 2 1 1/);
  });
});

describe('barre_shape', () => {
  const tools = buildTools(ws);
  it('places shapes on roots and names shapes at frets', async () => {
    const e = await exec(tools.barre_shape, { shape: 'E', roots: ['F', 'G', 'A'] });
    expect(e.positions.map((p: any) => p.frets)).toEqual(['1-3-3-2-1-1', '3-5-5-4-3-3', '5-7-7-6-5-5']);
    expect(e.template).toMatchObject({ chord: 'E', frets: '0-2-2-1-0-0' });
    const a = await exec(tools.barre_shape, { shape: 'A', frets: [3] });
    expect(a.positions[0]).toMatchObject({ chord: 'C', frets: 'x-3-5-5-5-3' });
    const am = await exec(tools.barre_shape, { shape: 'Am', roots: ['B'] });
    expect(am.positions[0]).toMatchObject({ chord: 'Bm', frets: 'x-2-4-4-3-2' });
    expect(await exec(buildTools(workspaceSchema.parse({ tuning: 'dropD' })).barre_shape, { shape: 'E', frets: [1] })).toHaveProperty('error');
  });

  it('agrees with the chord identifier at every fret', async () => {
    for (const shape of ['E', 'Em', 'E7', 'Em7', 'A', 'Am', 'A7', 'Am7', 'power6', 'power5']) {
      const out = await exec(tools.barre_shape, { shape, frets: [1, 2, 3, 4, 5, 6] });
      const out2 = await exec(tools.barre_shape, { shape, frets: [7, 8, 9, 10, 11, 12] });
      for (const p of [...out.positions, ...out2.positions]) {
        const frets = p.frets.split('-').map((f: string) => (f === 'x' ? null : Number(f)));
        const named = await exec(tools.chord_from_frets, { frets });
        const key = (sym: string) => { const c = parseChordSymbol(sym)!; return `${c.tones[0].pc}:${c.quality.id}`; };
        expect(named.candidates.map((c: any) => key(c.symbol)), `${shape} at ${p.barreFret}`).toContain(key(p.chord));
      }
    }
  });
});

describe('chord_changes', () => {
  it('validates the pair, finds shared fingers and recalls past scores', async () => {
    const w = workspaceSchema.parse({ practice: { changes: ['C–Am: best 31, last 28 a minute'] } });
    const t = buildTools(w);
    const out = await exec(t.chord_changes, { chords: ['C', 'Am'] });
    expect(out).toMatchObject({ applied: true, pair: 'C–Am', past: 'C–Am: best 31, last 28 a minute' });
    expect(out.sharedFretted.length).toBeGreaterThanOrEqual(2); // index on B string fret 1, middle on D string fret 2
    expect(out.moves).toContain('index finger stays on string 2 fret 1');
    const gc = await exec(t.chord_changes, { chords: ['G', 'C'] });
    expect(gc.sharedFretted).toMatch(/^none/);
    expect(await exec(t.chord_changes, { chords: ['C', 'Q'] })).toHaveProperty('error');
    expect(await exec(t.chord_changes, { chords: ['G', 'G'] })).toHaveProperty('error');
    // The same pair again in one answer (either way round) is refused: one drill card per pair.
    expect((await exec(t.chord_changes, { chords: ['Am', 'C'] })).error).toMatch(/already in this answer/);
  });

  it('progress keeps the best score per pair for the coach', async () => {
    const { bestChanges, coachSummary } = await import('@/lib/progress/store');
    const p = { version: 1 as const, level: null, events: [
      { type: 'changes' as const, pair: 'G–Em', count: 20, t: 1 },
      { type: 'changes' as const, pair: 'G–Em', count: 27, t: 2 },
      { type: 'changes' as const, pair: 'G–Em', count: 24, t: 3 },
    ], minutes: {}, plan: null } as never;
    expect(bestChanges(p)).toEqual({ 'G–Em': 27 });
    expect(coachSummary(p).changes).toEqual(['G–Em: best 27, last 24 a minute']);
  });
});
