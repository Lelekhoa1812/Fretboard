/**
 * Songsterr keeps a tab as note data (one JSON file per instrument part) rather
 * than as text: every note's string, fret and exact length, the voices (a
 * fingerstyle part usually has the melody in one and the bass in the other),
 * repeats with first and second endings, the capo and the tempo. This turns
 * that data into the app's Tab, played in order with the repeats taken.
 */
import type { Tab, TabEvent, TabNote, TabSection } from '../music/tab';

interface SsNote { string?: number; fret?: number; tie?: boolean; rest?: boolean; dead?: boolean }
interface SsBeat { notes?: SsNote[]; duration?: [number, number]; rest?: boolean }
interface SsMeasure { voices?: Array<{ beats?: SsBeat[] }>; signature?: [number, number]; repeatStart?: boolean; repeat?: number; alternateEnding?: number[]; marker?: { text?: string } | string }
export interface SsTrack { measures?: SsMeasure[]; tuning?: number[]; capo?: number; automations?: { tempo?: Array<{ measure?: number; bpm?: number }> } }

/** Bar indices in playing order: repeats taken, each ending played on its own pass. */
export function playingOrder(ms: SsMeasure[]): number[] {
  const order: number[] = [];
  let start = 0;
  let pass = 1;
  let count = 2;
  let bracket: number[] | null = null;
  let jumped = false;
  for (let i = 0; i < ms.length && order.length < ms.length * 8; ) {
    const m = ms[i];
    if (m.alternateEnding?.length) bracket = m.alternateEnding;
    const play = !bracket || bracket.includes(pass);
    // An ending for the last pass lasts one bar; an earlier one lasts until its repeat sign.
    const closes = !!m.repeat || (!!bracket && Math.max(...bracket) >= count);
    if (play) {
      order.push(i);
      if (m.repeatStart && !jumped) {
        start = i;
        pass = 1;
      }
    }
    jumped = false;
    if (play && m.repeat) {
      count = m.repeat;
      if (pass < m.repeat) {
        pass++;
        bracket = null;
        i = start;
        jumped = true;
        continue;
      }
    }
    if (closes) bracket = null;
    i++;
  }
  return order;
}

export function readSongsterrTrack(track: SsTrack, stringCount = 6): { tab: Tab; capo: number; bpm?: number; tuning: number[] } | { error: string } {
  const ms = track.measures ?? [];
  const tuning = track.tuning ?? [];
  if (!ms.length || tuning.length !== stringCount) return { error: tuning.length && tuning.length !== stringCount ? `That part is for a ${tuning.length}-string instrument.` : 'That part has no notes.' };
  // Songsterr numbers strings from the highest; the app from the lowest.
  const low = (s: number) => stringCount - 1 - s;
  const openMidi = (s: number) => tuning[s];
  let sig: [number, number] = [4, 4];
  const sigs = ms.map((m) => (sig = m.signature ?? sig));
  // The piece's metre is the one most bars use: a first bar is often a short pickup (1/8 before a 12/8 piece).
  const tally = new Map<string, number>();
  for (const x of sigs) tally.set(x.join('/'), (tally.get(x.join('/')) ?? 0) + 1);
  const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0].split('/').map(Number) as [number, number];
  // A beat is a quarter, or a dotted quarter in 6/8, 9/8 and 12/8.
  const unit = top[1] === 8 && top[0] % 3 === 0 ? 3 / 8 : 1 / top[1];
  const beatsPerBar = Math.round(((top[0] / top[1]) / unit) * 1000) / 1000;
  const voices = Math.max(...ms.map((m) => m.voices?.length ?? 0));
  const order = playingOrder(ms);
  const events: TabEvent[] = [];
  let maxFret = 0;
  // One continuous clock: a 2/4 bar inside 4/4 keeps its true length, and bar lines are drawn every full bar.
  let clock = 0;
  const startOf: number[] = [];
  order.forEach((mi) => {
    const m = ms[mi];
    const own = sigs[mi];
    const length = (own[0] / own[1]) / unit;
    startOf.push(clock);
    const at = new Map<number, TabNote[]>();
    const dur = new Map<number, number>();
    m.voices?.forEach((v, vi) => {
      let t = 0;
      for (const b of v.beats ?? []) {
        const d = b.duration ? (b.duration[0] / b.duration[1]) / unit : 1;
        const played = (b.rest ? [] : b.notes ?? []).filter((n) => typeof n.fret === 'number' && typeof n.string === 'number' && !n.tie && !n.rest && !n.dead && n.string >= 0 && n.string < stringCount);
        if (played.length && t < length - 1e-6) {
          const key = Math.round(t * 1000) / 1000;
          const list = at.get(key) ?? [];
          for (const n of played) {
            const s = low(n.string!);
            if (list.some((x) => x.string === s)) continue;
            maxFret = Math.max(maxFret, n.fret!);
            // With two voices, the lower one is the bass: the thumb plays it.
            const finger = voices > 1 ? (vi === voices - 1 ? 'p' : n.string! <= 0 ? 'a' : n.string! === 1 ? 'm' : 'i') : undefined;
            list.push({ string: s, fret: n.fret!, midi: openMidi(n.string!) + n.fret!, ...(finger ? { finger } : {}) } as TabNote);
          }
          at.set(key, list);
          dur.set(key, Math.max(dur.get(key) ?? 0, d));
        }
        t += d;
      }
    });
    for (const key of [...at.keys()].sort((a, b) => a - b)) {
      const when = clock + key;
      events.push({ at: when, dur: Math.min(dur.get(key)!, length - key), notes: at.get(key)!.sort((a, b) => a.string - b.string), bar: Math.floor(when / beatsPerBar + 1e-9) });
    }
    clock += length;
  });
  if (!events.length) return { error: 'That part has no notes.' };
  const bars = Math.ceil(clock / beatsPerBar - 1e-9);
  // Chapters: the tab's own markers, or parts of eight bars.
  const sections: TabSection[] = [];
  const marks = order.map((mi, k) => {
    const mk = ms[mi].marker;
    return { name: typeof mk === 'string' ? mk : mk?.text, bar: Math.floor(startOf[k] / beatsPerBar + 1e-9) };
  });
  if (marks.some((x) => x.name)) {
    for (const x of marks) if (x.name && sections.at(-1)?.from !== x.bar) sections.push({ name: x.name, from: x.bar, to: x.bar });
    sections.forEach((c, k) => (c.to = (sections[k + 1]?.from ?? bars) - 1));
    if (sections.length && sections[0].from > 0) sections.unshift({ name: 'Opening', from: 0, to: sections[0].from - 1 });
  } else for (let b = 0; b < bars; b += 8) sections.push({ name: `Part ${sections.length + 1}`, from: b, to: Math.min(bars, b + 8) - 1 });
  // The tempo the piece starts at: the first marking, wherever it sits.
  const bpm = [...(track.automations?.tempo ?? [])].sort((a, b) => (a.measure ?? 0) - (b.measure ?? 0)).find((x) => x.bpm)?.bpm;
  return {
    tab: { meter: [top[0], top[1]], bars, events, maxFret, ...(sections.length > 1 ? { sections } : {}) },
    capo: Math.max(0, Math.min(12, track.capo ?? 0)),
    ...(bpm ? { bpm: Math.round(bpm) } : {}),
    tuning,
  };
}
