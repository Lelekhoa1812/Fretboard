'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
import { pc } from '@/lib/theory/notes';
import type { Voicing } from '@/lib/theory/voicings';
import { click, now, stopAll, strum } from '@/lib/audio/synth';
import { chooseShapes, easierTab, type Tab, type TabEvent, type TabNote } from '@/lib/music/tab';
import { typeset } from '../Typeset';
import { IconPlay, IconStop } from '../icons';
import { ChordBox } from '../explore/Explorer';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { useKeepAwake } from '@/lib/device';

export interface TabInput {
  title: string;
  composer?: string;
  section?: string;
  kind: 'fingerstyle' | 'melody' | 'chord-melody' | 'pasted';
  source?: string;
  level: string;
  bpm: number;
  key?: string;
}
export interface TabOutput {
  tab: Tab;
  capo: number;
  chords: string[];
  strings: string[];
  text: string;
  pattern: { id: string; name: string; how: string } | null;
  notes: string[];
  fromMemory: boolean;
  /** What the app actually built, when it differs from what was asked (older cards lack it). */
  kind?: TabInput['kind'];
  source?: string;
  /** A note-for-note tab of this song that the app found, offered on a chords-only card. */
  tabOffer?: { title: string; artist: string; url: string };
  /** The tempo the card plays at, when the source set it (a linked tab's own tempo). */
  bpm?: number;
  /** The page a linked tab was read from. */
  from?: { site: string; url: string; title?: string; artist?: string; arranger?: string };
  /** What the app found when it checked the tab: the right song, and what kind of part it is. */
  tabCheck?: { right: boolean; texture: 'fingerstyle' | 'melody' | 'strummed' | 'sparse'; label: string; bars: number; maxFret: number; excerpt: boolean };
}

/** What the hands practise: the whole thing, or one part of it. */
type Mode = 'all' | 'shapes' | 'open' | 'melody' | 'bass';
interface Step {
  id: string;
  label: string;
  hint: string;
  mode: Mode;
  speed: number;
  loop: 'start' | null;
}

const ROW = 15; // px between strings
const MIN_BPM = 30;
const MAX_BPM = 220;
const CLEF = 40; // room for string names and the TAB clef
const PAD = 14; // inside each bar, before the first note
const TOP = 26; // chord names sit above the staff
const LEVEL_NEXT: Record<string, string> = { beginner: 'intermediate', intermediate: 'advanced', advanced: 'expert' };
const KIND_LABEL: Record<TabInput['kind'], string> = { fingerstyle: 'Fingerstyle', melody: 'Melody', 'chord-melody': 'Chord melody', pasted: 'Your tab' };
// The thumb and the top voice carry the music; the inner fingers sit back.
const GAIN: Record<string, number> = { p: 0.95, a: 0.8, m: 0.62, i: 0.62 };

function stepsFor(kind: TabInput['kind'], hasShapes = false, guitar = true): Step[] {
  if (kind === 'fingerstyle')
    return [
      { id: 'shapes', label: 'Hold the shapes', hint: 'Left hand only: each chord strummed once per bar, so you can practise moving between the shapes.', mode: 'shapes', speed: 60, loop: null },
      { id: 'open', label: 'Right hand only', hint: 'Pick the pattern on open strings with no chords, until your thumb and fingers know where to go.', mode: 'open', speed: 60, loop: 'start' },
      { id: 'slow', label: 'Two bars slowly', hint: 'Both hands together on the first two bars, slowly, on a loop. Tap any bar number to loop that bar instead.', mode: 'all', speed: 50, loop: 'start' },
      { id: 'full', label: 'Whole phrase', hint: 'The whole phrase. Raise the speed a little each time it feels easy.', mode: 'all', speed: 80, loop: null },
    ];
  if (kind === 'pasted')
    return [
      ...(hasShapes ? [{ id: 'shapes', label: 'Hold the shapes', hint: 'Left hand only: the chord each bar spells, strummed once, so you know where the hand sits before you pick.', mode: 'shapes' as Mode, speed: 60, loop: null }] : []),
      // Melody and bass are told apart by the guitar's picking fingers (thumb or i, m, a), so only a guitar gets these steps.
      ...(guitar
        ? [
            { id: 'melody', label: 'Melody alone', hint: 'Only the fingers’ notes (i, m, a): the tune on its own, so you hear what to bring out.', mode: 'melody' as Mode, speed: 60, loop: null },
            { id: 'bass', label: 'Bass alone', hint: 'Only the thumb’s notes on the three bass strings. Keep them even and a little softer than the tune.', mode: 'bass' as Mode, speed: 60, loop: null },
          ]
        : []),
      { id: 'slow', label: 'Two bars slowly', hint: 'Both hands on the first two bars, slowly, on a loop. Tap any bar number to loop the bar that trips you up.', mode: 'all', speed: 50, loop: 'start' },
      { id: 'full', label: 'Whole piece', hint: 'All of it. Raise the speed a little each time it feels easy; loop any bar that falls apart.', mode: 'all', speed: 80, loop: null },
    ];
  if (kind === 'chord-melody')
    return [
      { id: 'melody', label: 'Melody alone', hint: 'Only the tune, so you hear what the fingers are singing.', mode: 'melody', speed: 60, loop: null },
      { id: 'bass', label: 'Bass alone', hint: 'Only the thumb’s bass notes.', mode: 'bass', speed: 60, loop: null },
      { id: 'slow', label: 'Together, two bars', hint: 'Thumb and melody together on the first two bars, slowly, on a loop.', mode: 'all', speed: 50, loop: 'start' },
      { id: 'full', label: 'Whole phrase', hint: 'The whole phrase. Let the melody ring over the bass.', mode: 'all', speed: 80, loop: null },
    ];
  return [
    { id: 'slow', label: 'Two bars slowly', hint: 'The first two bars slowly, on a loop. Tap any bar number to loop that bar instead.', mode: 'all', speed: 50, loop: 'start' },
    { id: 'full', label: 'Whole phrase', hint: 'The whole phrase. Raise the speed a little each time it feels easy.', mode: 'all', speed: 80, loop: null },
  ];
}

/** The tab as the current practice step plays and shows it. */
function shape(tab: Tab, mode: Mode): TabEvent[] {
  if (mode === 'open') return tab.events.map((e) => ({ ...e, notes: e.notes.map((x) => ({ ...x, fret: 0, midi: x.midi - x.fret })) }));
  if (mode === 'melody') return tab.events.map((e) => ({ ...e, notes: e.notes.filter((x) => x.finger !== 'p') })).filter((e) => e.notes.length);
  if (mode === 'bass') return tab.events.map((e) => ({ ...e, notes: e.notes.filter((x) => x.finger === 'p') })).filter((e) => e.notes.length);
  if (mode === 'shapes') {
    // One strum per chord per bar: every note of that span, together.
    const out: TabEvent[] = [];
    for (const e of tab.events) {
      const last = out.at(-1);
      if (last && last.chord === e.chord && last.bar === e.bar) {
        for (const x of e.notes) if (!last.notes.some((y) => y.string === x.string)) last.notes.push(x);
        last.dur = e.at + e.dur - last.at;
      } else out.push({ ...e, notes: [...e.notes] });
    }
    return out.map((e) => ({ ...e, notes: [...e.notes].sort((a, b) => a.string - b.string) }));
  }
  return tab.events;
}

let stopOther: (() => void) | null = null;

/**
 * Tab the app worked out, drawn as real tab (staff lines, string names,
 * rhythm under the staff, picking fingers), with the left-hand shapes, a
 * step-by-step way to practise it, and playback at any speed with a loop.
 */
export function TabCard({ input: asked, output, onSend, interactive }: { input: TabInput; output: TabOutput; onSend: (t: string) => void; interactive: boolean }) {
  const input: TabInput = { ...asked, kind: output.kind ?? asked.kind, source: output.source ?? asked.source, bpm: output.bpm ?? asked.bpm };
  const { tab: written, strings } = output;
  const { state, dispatch } = useWorkbench();
  const { revealNeck, toast } = useShell();
  const n = strings.length;
  // Picking-hand letters (p, i, m, a) are guitar technique; chord shapes belong to instruments that hold chords (guitar, ukulele), not a bass.
  const guitar = state.instrument === 'guitar';
  const holdsChords = INSTRUMENT_BY_ID.get(state.instrument)?.family === 'fretted' && !state.instrument.startsWith('bass');
  // A tab someone else wrote can be thinned to its melody and bass, for a learner not ready for every note.
  const easier = useMemo(() => {
    if (input.kind !== 'pasted') return null;
    const e = easierTab(written, n, input.level === 'beginner' ? 'beginner' : 'intermediate');
    const count = (t: Tab) => t.events.reduce((k, x) => k + x.notes.length, 0);
    return count(e) <= count(written) * 0.85 ? e : null;
  }, [written, n, input.kind, input.level]);
  const [simple, setSimple] = useState(() => !!easier && input.level === 'beginner');
  const tab = simple && easier ? easier : written;
  const beatsPerBar = tab.meter[0] === 12 ? 4 : tab.meter[0] === 6 ? 2 : tab.meter[0];
  const steps = useMemo(() => stepsFor(input.kind, holdsChords && input.kind === 'pasted' && tab.events.some((e) => e.chord), guitar), [input.kind, tab, holdsChords, guitar]);
  const [step, setStep] = useState<string>(steps.at(-1)!.id);
  const cur = steps.find((x) => x.id === step) ?? steps.at(-1)!;
  const [mode, setMode] = useState<Mode>('all');
  const [playing, setPlaying] = useState(false);
  useKeepAwake(playing);
  // Tempo in bpm, from a slow practice pace up to well past the original.
  const pace = (pct: number) => Math.max(MIN_BPM, Math.round((input.bpm * pct) / 100));
  const maxBpm = Math.max(MAX_BPM, input.bpm);
  const [tempo, setTempo] = useState(() => pace(input.level === 'beginner' ? 60 : 80));
  const [countIn, setCountIn] = useState(true);
  // A click on every beat while it plays, at whatever tempo is set.
  const [metronome, setMetronome] = useState(false);
  // Speed trainer: loops the passage and raises the tempo every two passes, up to the original.
  const [trainer, setTrainer] = useState(false);
  // Light the notes being played on the neck above, as they sound.
  const [follow, setFollow] = useState(true);
  const [loop, setLoop] = useState<[number, number] | null>(null);
  // A whole song comes in chapters (intro, verse, chorus…): one is shown and played at a time, or all of it.
  const chapters = tab.sections && tab.sections.length > 1 ? tab.sections : null;
  const [chapter, setChapter] = useState<number | null>(chapters ? 0 : null);
  const range: [number, number] = chapters && chapter !== null ? [chapters[chapter].from, chapters[chapter].to] : [0, tab.bars - 1];
  const [at, setAt] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  const staffRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [paste, setPaste] = useState('');
  const pasteRef = useRef<HTMLDetailsElement>(null);
  const openPaste = () => {
    const d = pasteRef.current;
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    d.querySelector('textarea')?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const el = staffRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  // Space by the shortest gap between notes, so a melody in quarters stays compact and fast picking stays legible.
  const perBeat = useMemo(() => {
    let gap = 1;
    for (let i = 1; i < tab.events.length; i++) {
      const d = tab.events[i].at - tab.events[i - 1].at;
      if (d > 0.01) gap = Math.min(gap, d);
    }
    return Math.max(30, Math.ceil(22 / gap));
  }, [tab]);
  const minBar = PAD + beatsPerBar * perBeat;
  const perLine = Math.max(1, Math.floor((width - CLEF) / minBar));
  const barW = Math.min((width - CLEF) / perLine, minBar * 1.6);
  const scale = (barW - PAD) / (beatsPerBar * perBeat);
  // Lines of bars; each chapter starts on a new line under its name.
  const [r0, r1] = range;
  const lines = useMemo(() => {
    const parts = chapters ? chapters.filter((c) => c.to >= r0 && c.from <= r1) : [{ name: '', from: r0, to: r1, repeats: undefined }];
    return parts.flatMap((c) => {
      const count = c.to - c.from + 1;
      return Array.from({ length: Math.ceil(count / perLine) }, (_, l) => ({
        title: l === 0 && chapters ? `${c.name}${c.repeats ? ` · play ${c.repeats} times` : ''}` : '',
        bars: Array.from({ length: Math.min(perLine, count - l * perLine) }, (_, k) => c.from + l * perLine + k),
      }));
    });
  }, [chapters, r0, r1, perLine]);

  // The left-hand shape for each chord: the engine's voicing when the tab plays exactly it, else the notes the tab plays.
  const shapes = useMemo(() => {
    if (!holdsChords || (input.kind !== 'fingerstyle' && input.kind !== 'pasted')) return [];
    // Only the shapes of the chapter on screen, so a long piece does not show a wall of diagrams.
    const inView = tab.events.filter((e) => e.bar >= r0 && e.bar <= r1);
    const order: string[] = [];
    for (const e of inView) if (e.chord && order.at(-1) !== e.chord) order.push(e.chord);
    const voicings = chooseShapes(order, getTuning(state.instrument, state.tuning), input.level === 'advanced' || input.level === 'expert' ? 'neck' : 'open');
    const seen = new Map<string, Voicing>();
    order.forEach((sym, i) => {
      if (seen.has(sym)) return;
      const played = new Map<number, TabNote>();
      for (const e of inView) if (e.chord === sym) for (const x of e.notes) if (!played.has(x.string)) played.set(x.string, x);
      const v = voicings[i];
      if (v && [...played].every(([s, x]) => v.frets[s] === x.fret)) {
        seen.set(sym, v);
        return;
      }
      const c = parseChordSymbol(sym);
      const frets = strings.map((_, s) => played.get(s)?.fret ?? null);
      seen.set(sym, {
        id: `tab-${sym}`,
        frets,
        fingers: frets.map(() => null),
        notes: [...played.values()].map((x) => ({ string: x.string, fret: x.fret, midi: x.midi, pc: 0, interval: c && (((x.midi - output.capo) % 12) + 12) % 12 === pc(c.root) ? '1' : '', label: '', finger: 0 })),
        baseFret: 1,
        bassInterval: '',
        span: 0,
        score: 0,
        tags: [],
      });
    });
    return [...seen];
  }, [tab, r0, r1, input.kind, input.level, state.instrument, state.tuning, strings, output.capo, holdsChords]);

  const events = useMemo(() => {
    const evs = shape(tab, mode);
    if (mode !== 'shapes' || !shapes.length) return evs;
    // Holding the shapes: strum the whole shape the left hand holds, not just the strings the pattern picks.
    const tuning = getTuning(state.instrument, state.tuning);
    const full = new Map(shapes);
    return evs.map((e) => {
      const v = e.chord ? full.get(e.chord) : undefined;
      if (!v) return e;
      const notes = v.frets.flatMap((f, s) => (f === null ? [] : [{ string: s, fret: f, midi: tuning.strings[s] + f + output.capo } as TabNote]));
      return { ...e, notes } as TabEvent;
    });
  }, [tab, mode, shapes, state.instrument, state.tuning, output.capo]);

  const stop = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stopAll();
    setPlaying(false);
    setAt(null);
  };
  useEffect(() => () => { if (timer.current !== null) window.clearInterval(timer.current); }, []);

  const start = () => {
    stopOther?.();
    stopOther = stop;
    // The speed trainer loops whatever is in view when no bars are picked.
    const lp = loop ?? (trainer ? range : null);
    const [a, b] = lp ?? range;
    const list = events.filter((e) => e.bar >= a && e.bar <= b);
    if (!list.length) {
      toast(a === b ? `Bar ${a + 1} is a rest, with no notes to play. Pick a bar with notes.` : `Bars ${a + 1} to ${b + 1} have no notes to play.`);
      return;
    }
    const offset = a * beatsPerBar;
    const length = (b - a + 1) * beatsPerBar;
    let bpm = tempo;
    const step = Math.max(2, Math.round(input.bpm * 0.05));
    const target = Math.max(tempo, input.bpm);
    const lead = countIn ? beatsPerBar : 0;
    const t0 = now() + 0.1;
    if (countIn) for (let k = 0; k < beatsPerBar; k++) click(t0 + (k * 60) / bpm, k === 0);
    const melodic = input.kind === 'melody' || input.kind === 'chord-melody';
    // Each pass of the loop has its own start and tempo, so the trainer can speed up between passes.
    const passes: { start: number; spb: number }[] = [{ start: t0 + (lead * 60) / bpm, spb: 60 / bpm }];
    const timeOf = (p: number, beat: number) => passes[p].start + beat * passes[p].spb;
    let k = 0;
    let beat = 0;
    // A short look-ahead scheduler on the audio clock: steady timing, and the loop runs until stopped.
    const tick = () => {
      const horizon = now() + 0.35;
      for (;;) {
        if (k >= list.length) {
          if (!lp) break;
          const prev = passes.at(-1)!;
          if (trainer && passes.length % 2 === 0 && bpm < target) {
            bpm = Math.min(target, bpm + step);
            setTempo(bpm);
          }
          passes.push({ start: prev.start + length * prev.spb, spb: 60 / bpm });
          k = 0;
        }
        const e = list[k];
        const p = passes.length - 1;
        const when = timeOf(p, e.at - offset);
        if (when > horizon) break;
        const ring = melodic ? e.dur * passes[p].spb * 1.1 + 0.05 : undefined;
        // A shape strum rolls low to high; picked notes together sound together.
        e.notes.forEach((x, j) => strum([x.midi], { when: when + (mode === 'shapes' ? j * 0.03 : 0), gapMs: 0, duration: ring, gain: x.finger ? GAIN[x.finger] : 0.85 }));
        k++;
      }
      if (metronome) {
        for (;;) {
          const p = Math.floor(beat / length);
          if (p >= passes.length || (!lp && beat >= length)) break;
          const when = timeOf(p, beat % length);
          if (when > horizon) break;
          click(when, (beat % length) % beatsPerBar === 0);
          beat++;
        }
      }
      const t = now();
      if (t < passes[0].start) setAt(null);
      else {
        let p = passes.length - 1;
        while (p > 0 && passes[p].start > t) p--;
        let shown: number | null = null;
        for (const e of list) if (timeOf(p, e.at - offset) <= t) shown = e.at;
        setAt(shown);
      }
      const last = list.at(-1)!;
      if (!lp && t > timeOf(0, last.at - offset) + last.dur * passes[0].spb + 0.4) stop();
    };
    tick();
    timer.current = window.setInterval(tick, 40);
    setPlaying(true);
  };

  // The neck above follows the tab: the notes sounding now are lit where the tab plays them.
  useEffect(() => {
    if (!follow || !playing || at === null) return;
    const ev = events.find((e) => Math.abs(e.at - at) < 1e-6);
    if (!ev?.notes.length || strings.length !== getTuning(state.instrument, state.tuning).strings.length) return;
    dispatch({ type: 'set', patch: { view: 'notes', notePcs: [], coachNotes: null, range: null, voicingId: null, tapped: ev.notes.map((x) => `${x.string}:${x.fret + output.capo}`), caption: `${input.title}, bar ${ev.bar + 1}${ev.chord ? ` (${label(ev.chord)})` : ''}` } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, follow, playing]);

  const choose = (s: Step) => {
    if (playing) stop();
    setStep(s.id);
    setMode(s.mode);
    setTempo(pace(s.speed));
    setLoop(s.loop === 'start' ? [range[0], Math.min(range[0] + 1, range[1])] : null);
  };

  const pickChapter = (c: number | null) => {
    if (playing) stop();
    setChapter(c);
    setLoop(null);
  };

  const pickBar = (i: number) => {
    if (playing) stop();
    if (!loop) setLoop([i, i]);
    else if (i >= loop[0] && i <= loop[1]) setLoop(null);
    else setLoop([Math.min(loop[0], i), Math.max(loop[1], i)]);
  };

  const hear = (e: TabEvent) => e.notes.forEach((x) => strum([x.midi], { gapMs: 0, gain: x.finger ? GAIN[x.finger] : 0.85 }));

  const showShape = (sym: string, v: Voicing) => {
    const c = parseChordSymbol(sym);
    if (!c) return;
    dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v.id.startsWith('tab-') ? null : v.id, range: null, caption: `${input.title}: ${c.label}${output.capo ? ` (shape, capo ${output.capo})` : ''}`, coachNotes: null } });
    const sounding = tab.events.filter((e) => e.chord === sym).flatMap((e) => e.notes);
    const midis = v.frets.flatMap((f, s) => (f === null ? [] : [sounding.find((x) => x.string === s && x.fret === f)?.midi ?? getTuning(state.instrument, state.tuning).strings[s] + f + output.capo]));
    strum(midis);
    revealNeck();
  };

  // Keep the line being played in view.
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const playingLine = at === null ? -1 : lines.findIndex((ln) => ln.bars.includes(Math.floor(at / beatsPerBar + 1e-9)));
  useEffect(() => {
    if (playingLine >= 0) lineRefs.current[playingLine]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [playingLine]);

  const hasFingers = guitar && events.some((e) => e.notes.some((x) => x.finger));
  const staffTop = TOP;
  const staffBottom = staffTop + (n - 1) * ROW;
  const fingerY = staffBottom + 16;
  const stemTop = hasFingers ? staffBottom + 22 : staffBottom + 10;
  const stemBottom = stemTop + 15;
  const height = stemBottom + 4;
  const label = (sym: string) => parseChordSymbol(sym)?.label ?? sym;
  const beatOf = (e: TabEvent) => Math.floor(e.at + 1e-6);
  const xOf = (e: TabEvent, firstBar: number) => CLEF + (e.bar - firstBar) * barW + PAD + (e.at - e.bar * beatsPerBar) * perBeat * scale;

  return (
    <section className="tabc" aria-label={`Tab: ${input.title}`}>
      <header className="tabc__head">
        <h3 className="tabc__title">{typeset(input.title)}</h3>
        <p className="tabc__meta">
          {[output.from ? 'Linked tab' : KIND_LABEL[input.kind], input.section, input.composer, input.key && `key of ${parseChordSymbol(input.key)?.label ?? input.key}`, tab.meter.join('/'), `${input.bpm} bpm`, output.capo ? `capo ${output.capo}` : null].filter(Boolean).join(' · ')}
        </p>
        {output.from && (
          <p className="tabc__meta">
            Tab from{' '}
            <a href={output.from.url} target="_blank" rel="noopener noreferrer">
              {output.from.site}
            </a>
            {output.from.title ? `: ${output.from.title}${output.from.artist ? ` by ${output.from.artist}` : ''}${output.from.arranger ? `, arranged by ${output.from.arranger}` : ''}` : ''}, played as written with its rhythm.
          </p>
        )}
        {output.tabCheck && (
          <p className={`tabc__checked tabc__checked--${output.tabCheck.texture === 'fingerstyle' && output.tabCheck.right ? 'ok' : 'warn'}`}>
            {output.tabCheck.right ? 'Checked: this song' : 'Check: the title on the tab differs from the song asked for'} · {output.tabCheck.label} · {output.tabCheck.bars} bars{output.tabCheck.excerpt ? ' (an excerpt)' : ''} · up to fret {output.tabCheck.maxFret}
          </p>
        )}
        {output.fromMemory && <p className="tabc__unverified">From the coach’s memory, not checked against a source</p>}
        {input.kind === 'fingerstyle' && input.source !== 'user-supplied' && (
          <div className="tabc__honest" role="note">
            <p>
              <strong>Chords only, not the melody.</strong> This plays the song’s chords with a picking pattern, so it will not sound like the recording’s tune. The melody is copyrighted, so the coach does not write it out. Paste a tab you have (from a book, a lesson or a video’s description) and it becomes a card like this one, note for note.
            </p>
            {output.tabOffer && (
              <p>
                A note-for-note tab of this song is on Songsterr: <a href={output.tabOffer.url} target="_blank" rel="noopener noreferrer">{output.tabOffer.title}</a>{output.tabOffer.artist ? ` by ${output.tabOffer.artist}` : ''}.
              </p>
            )}
            {interactive && (
              <div className="tabc__honest-actions">
                {output.tabOffer && (
                  <button className="btn btn--primary btn--sm" onClick={() => onSend(`Load the note-for-note tab for "${input.title}": ${output.tabOffer!.url}`)}>
                    Play the real tab
                  </button>
                )}
                <button className="btn btn--secondary btn--sm" onClick={openPaste}>
                  Paste the melody tab
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {(output.notes.length > 0 || output.pattern) && (
        <ul className="tabc__notes">
          {output.notes.map((x) => (
            <li key={x}>{x}</li>
          ))}
          {output.pattern && (
            <li>
              <strong>{output.pattern.name}.</strong> {typeset(output.pattern.how)}
            </li>
          )}
        </ul>
      )}

      {shapes.length > 0 && (
        <div className="tabc__shapes" role="group" aria-label="Left-hand shapes. Select one to see it on the fretboard.">
          {shapes.map(([sym, v]) => (
            <button key={sym} className="tabc__shape" onClick={() => showShape(sym, v)} aria-label={`${label(sym)}: show the shape on the fretboard and hear it`}>
              <ChordBox voicing={v} strings={n} />
              <span>{label(sym)}</span>
            </button>
          ))}
        </div>
      )}

      {easier && (
        <div className="tabc__version" role="radiogroup" aria-label="Which version to play">
          <button role="radio" aria-checked={!simple} className="tabc__chapter" onClick={() => { stop(); setSimple(false); }}>
            As written<span className="tabc__chapterbars">every note</span>
          </button>
          <button role="radio" aria-checked={simple} className="tabc__chapter" onClick={() => { stop(); setSimple(true); }}>
            Easier<span className="tabc__chapterbars">{input.level === 'beginner' ? 'melody, bass on the main beats' : 'melody and bass only'}</span>
          </button>
        </div>
      )}

      {chapters && (
        <div className="tabc__chapters" role="radiogroup" aria-label="Chapters of the song: play one at a time">
          {chapters.map((c, i) => (
            <button key={i} role="radio" aria-checked={chapter === i} className="tabc__chapter" onClick={() => pickChapter(i)}>
              {c.name}
              <span className="tabc__chapterbars">{c.from === c.to ? `bar ${c.from + 1}` : `bars ${c.from + 1}–${c.to + 1}`}{c.repeats ? ` ×${c.repeats}` : ''}</span>
            </button>
          ))}
          <button role="radio" aria-checked={chapter === null} className="tabc__chapter" onClick={() => pickChapter(null)}>
            Whole song<span className="tabc__chapterbars">{tab.bars} bars</span>
          </button>
        </div>
      )}

      <div className="tabc__steps" role="radiogroup" aria-label="Practise it step by step">
        {steps.map((s, i) => (
          <button key={s.id} role="radio" aria-checked={s.id === step} className="tabc__step" onClick={() => choose(s)}>
            <span className="tabc__stepno" aria-hidden>{i + 1}</span>
            {s.id === 'full' && chapters ? (chapter === null ? 'Whole song' : 'Whole chapter') : s.label}
          </button>
        ))}
      </div>
      <p className="tabc__hint">{cur.hint}</p>

      <div className="tabc__staff" ref={staffRef} role="group" aria-label="Tab, line by line. Select a bar number to loop it; select a note to hear it.">
        {lines.map(({ bars, title }, l) => {
          const w = CLEF + bars.length * barW;
          const first = bars[0];
          const lineEvents = events.filter((e) => e.bar >= first && e.bar <= bars.at(-1)!);
          const playingEvent = at === null ? null : lineEvents.find((e) => Math.abs(e.at - at) < 1e-6) ?? null;
          // Beams join the short notes of one beat; a lone short note gets a flag.
          const groups = new Map<number, TabEvent[]>();
          for (const e of lineEvents) if (e.dur < 1 - 1e-6) groups.set(beatOf(e), [...(groups.get(beatOf(e)) ?? []), e]);
          const chordAt = new Set<TabEvent>();
          let lastChord: string | undefined;
          for (const e of lineEvents) {
            if (e.chord && e.chord !== lastChord) chordAt.add(e);
            lastChord = e.chord;
          }
          return (
            <div key={`${chapter}-${l}`} className="tabc__line" ref={(el) => { lineRefs.current[l] = el; }}>
              {title && <h4 className="tabc__linetitle">{title}</h4>}
              <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={`Bars ${first + 1} to ${bars.at(-1)! + 1}`}>
                {strings.map((name, s) => (
                  <text key={`n${s}`} x={9} y={staffTop + (n - 1 - s) * ROW + 3.5} className="tabc__sname" textAnchor="middle">
                    {name}
                  </text>
                ))}
                {['T', 'A', 'B'].map((ch, j) => (
                  <text key={ch} x={27} y={staffTop + ((n - 1) * ROW) / 2 - 9 + j * 12} className="tabc__clef" textAnchor="middle">
                    {ch}
                  </text>
                ))}
                {strings.map((_, s) => (
                  <line key={`s${s}`} x1={CLEF - 4} x2={w} y1={staffTop + (n - 1 - s) * ROW} y2={staffTop + (n - 1 - s) * ROW} className="tabc__string" />
                ))}
                <line x1={CLEF - 4} x2={CLEF - 4} y1={staffTop} y2={staffBottom} className="tabc__barline" />
                {bars.map((b, k) => {
                  const x0 = CLEF + k * barW;
                  const inLoop = loop && b >= loop[0] && b <= loop[1];
                  return (
                    <g key={`b${b}`}>
                      {inLoop && <rect x={x0} y={staffTop - 5} width={barW} height={staffBottom - staffTop + 10} className="tabc__loopbg" />}
                      <line x1={x0 + barW - 0.5} x2={x0 + barW - 0.5} y1={staffTop} y2={staffBottom} className={b === tab.bars - 1 ? 'tabc__barline tabc__barline--end' : 'tabc__barline'} />
                    </g>
                  );
                })}
                {playingEvent && <rect x={xOf(playingEvent, first) - 9} y={staffTop - 7} width={18} height={staffBottom - staffTop + 14} rx={4} className="tabc__cursor" />}
                {lineEvents.map((e) => {
                  const x = xOf(e, first);
                  const on = playingEvent === e;
                  const fingers = [...new Set(e.notes.map((y) => y.finger).filter(Boolean))].join('');
                  const lone = e.dur < 1 - 1e-6 && (groups.get(beatOf(e))?.length ?? 0) === 1;
                  const dotted = [0.75, 1.5, 3].some((d) => Math.abs(e.dur - d) < 1e-6);
                  return (
                    <g key={`e${e.at}`} className={`tabc__ev ${on ? 'is-on' : ''}`} onClick={() => hear(e)} role="presentation">
                      {chordAt.has(e) && mode !== 'open' && (
                        <text x={x - 5} y={12} className="tabc__chord">{label(e.chord!)}</text>
                      )}
                      {e.notes.map((y) => {
                        const cy = staffTop + (n - 1 - y.string) * ROW;
                        const wide = String(y.fret).length > 1;
                        return (
                          <g key={y.string}>
                            <rect x={x - (wide ? 9 : 6)} y={cy - 7.5} width={wide ? 18 : 12} height={15} rx={3} className="tabc__nbg" />
                            <text x={x} y={cy + 4.5} className="tabc__fret" textAnchor="middle">{y.fret}</text>
                          </g>
                        );
                      })}
                      {hasFingers && fingers && <text x={x} y={fingerY} className="tabc__finger" textAnchor="middle">{fingers}</text>}
                      {e.dur < 2 - 1e-6 && <line x1={x} x2={x} y1={stemTop} y2={stemBottom} className="tabc__stem" />}
                      {lone && <path d={`M ${x} ${stemBottom} q 6 -3 7 -9`} className="tabc__flag" />}
                      {lone && e.dur <= 0.25 + 1e-6 && <path d={`M ${x} ${stemBottom - 4} q 6 -3 7 -9`} className="tabc__flag" />}
                      {dotted && <circle cx={x + 4} cy={stemBottom - 2} r={1.4} className="tabc__dot" />}
                    </g>
                  );
                })}
                {[...groups.values()].filter((g) => g.length > 1).map((g) => {
                  const x1 = xOf(g[0], first);
                  const x2 = xOf(g.at(-1)!, first);
                  return (
                    <g key={`beam${g[0].at}`}>
                      <line x1={x1} x2={x2} y1={stemBottom} y2={stemBottom} className="tabc__beam" />
                      {g.every((e) => e.dur <= 0.25 + 1e-6) && <line x1={x1} x2={x2} y1={stemBottom - 4} y2={stemBottom - 4} className="tabc__beam" />}
                    </g>
                  );
                })}
              </svg>
              <div className="tabc__barnos" style={{ paddingLeft: CLEF }}>
                {bars.map((b) => {
                  const inLoop = loop && b >= loop[0] && b <= loop[1];
                  return (
                    <button key={b} className={`tabc__barno ${inLoop ? 'is-loop' : ''}`} style={{ width: barW }} onClick={() => pickBar(b)} aria-pressed={!!inLoop} aria-label={`Bar ${b + 1}${inLoop ? ', looping' : ', loop this bar'}`}>
                      {b + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="tabc__controls">
        <button className="btn btn--primary btn--sm" onClick={() => (playing ? stop() : start())} aria-label={playing ? 'Stop' : loop ? (loop[0] === loop[1] ? `Play bar ${loop[0] + 1} on a loop` : `Play bars ${loop[0] + 1} to ${loop[1] + 1} on a loop`) : 'Play'}>
          {playing ? <IconStop width={14} height={14} /> : <IconPlay width={14} height={14} />}
          {playing ? 'Stop' : loop ? (loop[0] === loop[1] ? `Loop bar ${loop[0] + 1}` : `Loop bars ${loop[0] + 1}–${loop[1] + 1}`) : chapters && chapter !== null ? `Play ${chapters[chapter].name}` : 'Play'}
        </button>
        <label className="tabc__speed">
          <span>Tempo {tempo} bpm{tempo === input.bpm ? ' (original)' : ` · original ${input.bpm}`}</span>
          <input type="range" min={MIN_BPM} max={maxBpm} step={1} value={tempo} onChange={(e) => { if (playing) stop(); setTempo(Number(e.target.value)); }} aria-label="Tempo" aria-valuetext={`${tempo} beats per minute; the original is ${input.bpm}`} />
        </label>
        <label className="tabc__check">
          <input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} /> Count-in
        </label>
        <label className="tabc__check">
          <input type="checkbox" checked={metronome} onChange={(e) => { if (playing) stop(); setMetronome(e.target.checked); }} /> Click
        </label>
        <label className="tabc__check">
          <input type="checkbox" checked={trainer} onChange={(e) => { if (playing) stop(); setTrainer(e.target.checked); }} /> Speed trainer
        </label>
        <label className="tabc__check">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Show on neck
        </label>
      </div>
      {trainer && (
        <p className="tabc__meta" role="status">
          {tempo >= input.bpm ? `At the original tempo, ${input.bpm} bpm: the loop keeps going until you stop it.` : `Speed trainer: ${tempo} bpm now, ${Math.max(2, Math.round(input.bpm * 0.05))} bpm faster every two passes, up to ${input.bpm}. Stop and lower the tempo if it falls apart.`}
        </p>
      )}

      {interactive && input.kind === 'fingerstyle' && input.source !== 'user-supplied' && (
        <details className="tabc__paste" ref={pasteRef}>
          <summary>Paste the melody tab</summary>
          <p className="tabc__meta">Paste a tab you have for “{input.title}” (from a book, a lesson or a video’s description), one line per string. The coach turns it into this kind of card, with picking fingers, shapes and practice steps.</p>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={7} spellCheck={false} aria-label={`Tab for ${input.title}`} placeholder={'e|-----0-----|\nB|---1---1---|\nG|-0-------0-|\nD|-----------|\nA|-3---------|\nE|-----------|'} />
          <button className="btn btn--primary btn--sm" disabled={!/\|.*\d/.test(paste)} onClick={() => onSend(`Here is a tab I have for "${input.title}". Make it playable and teach it to me at my level, section by section:\n${paste.trim()}`)}>
            Make it playable
          </button>
        </details>
      )}

      <details className="tabc__text">
        <summary>Tab as text{easier ? ' (as written)' : ''}</summary>
        <pre>{output.text}</pre>
      </details>

      {interactive && (
        <div className="tabc__actions">
          {LEVEL_NEXT[input.level] && input.kind !== 'pasted' && (
            <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Give me the ${LEVEL_NEXT[input.level]} version of "${input.title}"${input.section ? ` (${input.section})` : ''}.`)}>
              Make it harder
            </button>
          )}
          {chapters ? (
            chapter !== null && chapter + 1 < chapters.length && (
              <button className="btn btn--secondary btn--sm" onClick={() => pickChapter(chapter + 1)}>
                Next: {chapters[chapter + 1].name}
              </button>
            )
          ) : (
            <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Next phrase of "${input.title}", please.`)}>
              Next phrase
            </button>
          )}
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`I'm stuck on ${loop ? `bar${loop[0] === loop[1] ? '' : 's'} ${loop[0] + 1}${loop[0] === loop[1] ? '' : `–${loop[1] + 1}`}` : 'the hardest part'} of "${input.title}" (step: ${cur.label.toLowerCase()}). How should I practise it?`)}>
            Help with {loop ? (loop[0] === loop[1] ? `bar ${loop[0] + 1}` : `bars ${loop[0] + 1}–${loop[1] + 1}`) : 'the hard part'}
          </button>
        </div>
      )}
    </section>
  );
}
