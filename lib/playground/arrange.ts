import { INSTRUMENT_BY_ID, getTuning } from '../theory/instruments';
import { partRange } from '../music/parts';
import { chordPlaces, type PNote, type Score } from './score';

/**
 * A piece arranged for the instrument the learner plays.
 *
 * - Piano: every part stays; the keyboard shows them all and the learner picks a hand.
 * - A piece with parts written for the learner's instrument (a guitar piece on guitar, the
 *   cello part of a duet) keeps them, with a string and fret worked out for every note.
 * - Anything else: the learner gets the tune, the top line one note at a time (bass: the lowest
 *   line), moved by whole octaves into the instrument's range with a string and fret for every
 *   note, and the app plays everything else on piano underneath.
 *
 * The learner's part is always track 0; `learner` lists the tracks they play.
 */
/** learner: the tracks the user plays. parts: when the piece has a part for each of several players (a duet), the tracks they can choose between. */
export function arrangeFor(score: Score, instrument: string): { score: Score; learner: number[]; parts?: number[] } {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  if (!inst || inst.family === 'keyboard') {
    const s = structuredClone(score);
    return { score: s, learner: [s.tracks[0].id], ...(s.ensemble && s.tracks.length > 1 ? { parts: s.tracks.map((t) => t.id) } : {}) };
  }
  const tuning = getTuning(instrument, inst.tunings[0].id);
  const bowed = inst.family === 'bowed';
  const bass = instrument === 'bass4' || instrument === 'bass5';
  const maxFret = bowed ? 7 : 12;

  // Parts already written for this instrument keep every note, placed on the strings.
  const own = score.tracks.filter((t) => t.instrument === instrument || (bass && /^bass/.test(t.instrument)));
  if (own.length) {
    const ids = new Set(own.map((t) => t.id));
    // A part written for this very instrument keeps its tuning (drop D stays drop D).
    const ownTuning = own[0].instrument === instrument && inst.tunings.some((x) => x.id === own[0].tuning) ? own[0].tuning : inst.tunings[0].id;
    const strings = getTuning(instrument, ownTuning).strings;
    // A duet's parts are two players: each is placed on its own instrument. Voices of one player share it.
    const separate = !!score.ensemble && own.length > 1;
    const placed = separate
      ? own.flatMap((t) => placeChords(score.notes.filter((n) => n.track === t.id), strings, Math.max(maxFret, 12)))
      : placeChords(score.notes.filter((n) => ids.has(n.track)), strings, Math.max(maxFret, 12));
    const rest = score.notes.filter((n) => !ids.has(n.track));
    const order = [...own, ...score.tracks.filter((t) => !ids.has(t.id))];
    const renum = new Map(order.map((t, i) => [t.id, i]));
    return {
      score: {
        ...structuredClone(score),
        tracks: order.map((t, i) => ({ ...t, id: i, ...(ids.has(t.id) ? { tuning: ownTuning, instrument } : {}) })),
        notes: [...placed, ...rest].map((n) => ({ ...n, track: renum.get(n.track)! })),
      },
      learner: separate ? [0] : own.map((_, i) => i),
      ...(separate ? { parts: own.map((_, i) => i) } : {}),
    };
  }

  // The tune: the track whose notes sit highest (bass: lowest), one note at each moment.
  const avg = (id: number) => {
    const ns = score.notes.filter((n) => n.track === id);
    return ns.length ? ns.reduce((a, n) => a + n.midi, 0) / ns.length : bass ? Infinity : -Infinity;
  };
  const lineTrack = [...score.tracks].sort((a, b) => (bass ? avg(a.id) - avg(b.id) : avg(b.id) - avg(a.id)))[0].id;
  const chosen = new Set<PNote>();
  const line = skyline(score.notes.filter((n) => n.track === lineTrack), bass, chosen);
  const [lo, hi] = partRange(instrument);
  // The octave that fits the most notes; between octaves that fit as well, the one nearer the
  // middle of where the instrument plays easily (guitar music sounds an octave below the page, so
  // Für Elise lands in open position rather than up at the twelfth fret).
  const sortedMidis = line.map((n) => n.midi).sort((a, b) => a - b);
  const median = sortedMidis[Math.floor(sortedMidis.length / 2)] ?? (lo + hi) / 2;
  const centre = lo + 0.55 * (hi - lo);
  let shift = 0;
  let best = -1;
  let near = Infinity;
  for (const k of [0, -12, 12, -24, 24, -36, 36]) {
    const fit = line.filter((n) => n.midi + k >= lo && n.midi + k <= hi).length;
    const d = Math.abs(median + k - centre);
    if (fit > best || (fit === best && d < near)) {
      best = fit;
      near = d;
      shift = k;
    }
  }
  const midis = line.map((n) => {
    let m = n.midi + shift;
    while (m < lo) m += 12;
    while (m > hi) m -= 12;
    return m;
  });
  // Bowed strings stay in first position with open strings; fretted ones follow the hand.
  const places = bowed ? midis.map((m) => lowestPlace(m, tuning.strings, maxFret)) : placeLine(midis, tuning.strings, maxFret);
  const mine: PNote[] = line.map((n, i) => ({ midi: midis[i], start: n.start, dur: n.dur, track: 0, ...(places[i] ?? {}) }));
  const others = score.notes.filter((n) => !chosen.has(n)).map(({ midi, start, dur }) => ({ midi, start, dur, track: 1 }));
  return {
    score: {
      title: score.title,
      bpm: score.bpm,
      meter: score.meter,
      ...(score.info ? { info: score.info } : {}),
      tracks: [
        { id: 0, name: inst.name, voice: inst.voice, instrument: inst.id, tuning: inst.tunings[0].id },
        { id: 1, name: 'Piano (the app plays)', voice: 'piano', instrument: 'piano', tuning: 'standard' },
      ],
      notes: [...mine, ...others],
    },
    learner: [0],
  };
}

type Place = { string: number; fret: number };

/** The place with the lowest fret (first position and open strings). */
function lowestPlace(midi: number, strings: number[], maxFret: number): Place | null {
  let pos: Place | null = null;
  strings.forEach((open, s) => {
    const f = midi - open;
    if (f >= 0 && f <= maxFret && (!pos || f < pos.fret)) pos = { string: s, fret: f };
  });
  return pos;
}

/**
 * A line of notes placed the way a player's hand moves: the hand covers four frets from where the
 * first finger sits, open strings need no hand, and moving the hand or skipping strings costs more
 * the further it goes. The cheapest path through every note's places wins (Viterbi).
 */
export function placeLine(midis: number[], strings: number[], maxFret: number): Array<Place | null> {
  const N = strings.length;
  const H = maxFret + 1; // hand position (first finger's fret) 1..maxFret; 0 is unused
  const S = N + 1; // the string last played, or N for none yet
  const size = H * S;
  const key = (h: number, s: number) => h * S + s;
  let cost = new Float64Array(size).fill(Infinity);
  cost[key(1, N)] = 0; // start in first position
  const backs: Array<{ from: Int32Array; place: Int16Array; cands: Place[] }> = [];
  for (const m of midis) {
    const cands: Place[] = [];
    strings.forEach((open, s) => {
      const f = m - open;
      if (f >= 0 && f <= maxFret) cands.push({ string: s, fret: f });
    });
    const next = new Float64Array(size).fill(Infinity);
    const from = new Int32Array(size).fill(-1);
    const place = new Int16Array(size).fill(-1);
    for (let k = 0; k < size; k++) {
      const c0 = cost[k];
      if (c0 === Infinity) continue;
      const h = Math.floor(k / S);
      const ps = k % S;
      if (!cands.length) {
        // Out of reach on this instrument: it sounds, unplaced, and the hand stays.
        if (c0 < next[k]) {
          next[k] = c0;
          from[k] = k;
        }
        continue;
      }
      cands.forEach((c, ci) => {
        let nh = h;
        let move = 0;
        if (c.fret > 0 && (c.fret < h || c.fret > h + 3)) {
          nh = c.fret < h ? c.fret : Math.max(1, c.fret - 3);
          move = 1 + 0.3 * Math.abs(nh - h);
        }
        const skip = ps < N ? 0.15 * Math.abs(c.string - ps) : 0;
        const total = c0 + move + skip + 0.12 * c.fret;
        const nk = key(nh, c.string);
        if (total < next[nk]) {
          next[nk] = total;
          from[nk] = k;
          place[nk] = ci;
        }
      });
    }
    backs.push({ from, place, cands });
    cost = next;
  }
  let k = 0;
  for (let i = 1; i < size; i++) if (cost[i] < cost[k]) k = i;
  const out: Array<Place | null> = new Array(midis.length).fill(null);
  for (let i = midis.length - 1; i >= 0; i--) {
    const b = backs[i];
    const ci = b.place[k];
    out[i] = ci >= 0 ? b.cands[ci] : null;
    k = b.from[k];
    if (k < 0) break;
  }
  return out;
}

/** One note at each moment: the highest sounding (or lowest, for a bass line), cut where the next begins. */
export function skyline(notes: PNote[], lowest = false, picked?: Set<PNote>): PNote[] {
  const byStart = new Map<number, PNote>();
  // Notes within a 32nd of a beat of each other count as struck together (a rolled chord, a grace).
  for (const n of notes) {
    const k = Math.round(n.start * 32);
    const cur = byStart.get(k);
    if (!cur || (lowest ? n.midi < cur.midi : n.midi > cur.midi)) byStart.set(k, n);
  }
  // A note that starts while a higher (for a bass line, lower) note from earlier is still sounding is an inner voice, not the tune:
  // keeping it would cut the held note short and add a note the melody does not have.
  const heldOver = (n: PNote) => notes.some((m) => m.start < n.start - 1 / 32 && m.start + m.dur - n.start > 0.25 && (lowest ? m.midi < n.midi : m.midi > n.midi));
  const line = [...byStart.values()].filter((n) => !heldOver(n)).sort((a, b) => a.start - b.start);
  for (const n of line) picked?.add(n);
  return line.map((n, i) => {
    const next = line[i + 1];
    return next && n.start + n.dur > next.start ? { ...n, dur: Math.max(1 / 64, next.start - n.start) } : n;
  });
}

/** Notes struck together placed on separate strings; one that cannot be placed keeps sounding, with no string. */
function placeChords(notes: PNote[], strings: number[], maxFret: number): PNote[] {
  const groups = new Map<number, PNote[]>();
  for (const n of notes) {
    const k = Math.round(n.start * 480);
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  const out: PNote[] = [];
  for (const g of groups.values()) {
    if (g.every((n) => n.string !== undefined)) {
      out.push(...g);
      continue;
    }
    const all = [...g].sort((a, b) => a.midi - b.midi);
    const sorted = all.slice(0, strings.length);
    const places = chordPlaces(sorted.map((n) => n.midi), { id: 'own', name: 'own', strings }, maxFret);
    sorted.forEach((n, i) => {
      const { string: _s, fret: _f, ...plain } = n;
      out.push(places[i] ? { ...plain, ...places[i]! } : plain);
    });
    out.push(...all.slice(strings.length));
  }
  return out;
}
