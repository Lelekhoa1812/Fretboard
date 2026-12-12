'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID, PIANO_RANGE, getTuning } from '@/lib/theory/instruments';
import { VOICES, VOICE_BY_ID, type VoiceFamily } from '@/lib/audio/voices';
import { holdNote, loadVoice, playNote, voiceReady } from '@/lib/audio/synth';
import { createPlayer, type Player } from '@/lib/playground/player';
import { PIECES } from '@/lib/playground/pieces';
import {
  barBeats,
  emptyScore,
  isScore,
  loadScores,
  noteText,
  quantise,
  readNoteText,
  readTabText,
  saveScores,
  scoreEnd,
  tabOf,
  trackColour,
  type PNote,
  type Score,
  type Track,
} from '@/lib/playground/score';
import { whiteCount } from '@/lib/theory/piano';
import { Keyboard } from '../Keyboard';
import { useWorkbench } from '../state';
import { useShell } from '../shell';
import { FallingNotes } from './FallingNotes';
import { PianoRoll } from './PianoRoll';
import { PlayNeck } from './PlayNeck';

type View = 'stage' | 'grid' | 'write';
type Mode = 'listen' | 'along' | 'wait';

const CURRENT_KEY = 'fretboard.playground.current';
const FAMILIES: [VoiceFamily, string][] = [
  ['plucked', 'Plucked strings'],
  ['keys', 'Keyboards'],
  ['bowed', 'Bowed strings'],
  ['wind', 'Wind and brass'],
  ['percussion', 'Tuned percussion'],
];
// Computer keys as a piano: the home row is white keys from C, the row above the black keys.
const KEYMAP = ['a', 'w', 's', 'e', 'd', 'f', 't', 'g', 'y', 'h', 'u', 'j', 'k', 'o', 'l', 'p', ';', "'"];
const METERS: [number, number][] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [6, 8],
  [3, 8],
];
const LENGTHS: [number, string][] = [
  [0.25, '1/16'],
  [0.5, '1/8'],
  [1, '1/4'],
  [2, '1/2'],
  [4, 'Whole'],
];

/** The keys a score needs, padded to whole octaves, never fewer than three. */
function rangeFor(notes: PNote[]): [number, number] {
  if (!notes.length) return [48, 84];
  let lo = Math.min(...notes.map((n) => n.midi));
  let hi = Math.max(...notes.map((n) => n.midi));
  lo = Math.max(PIANO_RANGE[0], lo - (lo % 12) - (lo % 12 > 7 ? 0 : 0));
  hi = Math.min(PIANO_RANGE[1], hi + (12 - (hi % 12)));
  while (hi - lo < 36) {
    if (lo > 36) lo -= 12;
    else hi += 12;
  }
  return [lo, Math.min(PIANO_RANGE[1], hi)];
}

function initialScore(): Score {
  try {
    const raw = JSON.parse(localStorage.getItem(CURRENT_KEY) ?? 'null');
    if (isScore(raw)) return raw;
  } catch {
    /* nothing saved */
  }
  return structuredClone(PIECES[0].score);
}

/**
 * The Playground: write music as tab, notes or on a grid, or record it from a virtual
 * instrument, then hear it on any voice. Piano parts fall onto the keyboard like a lesson video,
 * and a learner can practise a hand while the app plays the other, or have it wait for each note.
 */
export function Playground() {
  const { state } = useWorkbench();
  const { toast } = useShell();
  const [score, setScoreState] = useState<Score>(() => emptyScore());
  const [ready, setReady] = useState(false);
  const [trackId, setTrackId] = useState(0);
  const [view, setView] = useState<View>('stage');
  const [mode, setMode] = useState<Mode>('listen');
  const [practise, setPractise] = useState<Set<number>>(new Set([0]));
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [metronome, setMetronome] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [noteLen, setNoteLen] = useState(1);
  const [snap, setSnap] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState<Score[]>([]);
  const [held, setHeld] = useState<Map<number, string>>(new Map());
  const [neckLit, setNeckLit] = useState<Map<string, string>>(new Map());
  const [tally, setTally] = useState<{ hit: number; miss: number; total: number } | null>(null);
  const [waiting, setWaiting] = useState<number[] | null>(null);
  const [octave, setOctave] = useState(4);

  // Load the last score after mount: localStorage is only there in the browser.
  useEffect(() => {
    const s = initialScore();
    setScoreState(s);
    setTrackId(s.tracks[0].id);
    setSaved(loadScores());
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => {
      try {
        localStorage.setItem(CURRENT_KEY, JSON.stringify(score));
      } catch {
        /* storage full: the score stays on screen */
      }
    }, 400);
    return () => clearTimeout(id);
  }, [score, ready]);

  const player = useRef<Player | null>(null);
  if (!player.current && typeof window !== 'undefined') player.current = createPlayer(score, { onEnd: () => setPlaying(false) });
  useEffect(() => () => player.current?.dispose(), []);
  useEffect(() => player.current?.setScore(score), [score]);
  useEffect(() => player.current?.setSpeed(speed), [speed]);
  useEffect(() => player.current?.setMetronome(metronome || recording), [metronome, recording]);
  const beat = useCallback(() => player.current?.beat() ?? 0, []);

  const setScore = useCallback((f: (s: Score) => Score) => setScoreState((s) => f(s)), []);
  const track = score.tracks.find((t) => t.id === trackId) ?? score.tracks[0];
  const trackInst = INSTRUMENT_BY_ID.get(track.instrument as never);
  const range = useMemo(() => rangeFor(score.notes), [score.notes]);
  const end = scoreEnd(score);
  const bar = barBeats(score.meter);

  // Practising: the learner's tracks are silent (they play them); the app plays the rest.
  const practising = mode !== 'listen';
  useEffect(() => player.current?.setSilent(practising ? practise : new Set()), [practising, practise]);
  useEffect(() => player.current?.setLoop(loop && end > 0 ? [0, end] : null), [loop, end]);

  // ---- Wait-for-me: the music stops at each of the learner's notes until they play it. ----
  const groups = useMemo(() => {
    const byStart = new Map<number, Set<number>>();
    for (const n of score.notes) if (practise.has(n.track)) byStart.set(n.start, (byStart.get(n.start) ?? new Set()).add(n.midi));
    return [...byStart.entries()].sort((a, b) => a[0] - b[0]).map(([start, midis]) => ({ start, midis }));
  }, [score.notes, practise]);
  const waitState = useRef({ idx: 0, got: new Set<number>() });
  const hitState = useRef(new Set<PNote>());

  useEffect(() => {
    if (!playing || mode !== 'wait') return;
    let raf = 0;
    const tick = () => {
      const p = player.current!;
      const w = waitState.current;
      const g = groups[w.idx];
      if (g && p.playing() && p.beat() >= g.start - 1e-3) {
        p.pause();
        setWaiting([...g.midis]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, mode, groups]);

  const loadVoices = useCallback(async (s: Score) => {
    const ids = [...new Set(s.tracks.map((t) => t.voice))];
    if (ids.every(voiceReady)) return;
    setLoading(true);
    await Promise.all(ids.map(loadVoice));
    setLoading(false);
  }, []);

  const play = async () => {
    const p = player.current!;
    if (playing) {
      p.pause();
      setPlaying(false);
      setWaiting(null);
      return;
    }
    await loadVoices(score);
    let from = p.beat();
    if (from >= end - 1e-3) from = 0;
    if (from === 0) {
      waitState.current = { idx: 0, got: new Set() };
      hitState.current = new Set();
      setTally(practising ? { hit: 0, miss: 0, total: score.notes.filter((n) => practise.has(n.track)).length } : null);
    } else if (mode === 'wait') {
      // Resume at the next note still to play.
      const i = groups.findIndex((g) => g.start >= from - 1e-3);
      waitState.current = { idx: i < 0 ? groups.length : i, got: new Set() };
    }
    setWaiting(null);
    p.play(from);
    setPlaying(true);
  };

  const rewind = () => {
    const p = player.current!;
    p.pause();
    p.play(0);
    p.pause();
    setPlaying(false);
    setWaiting(null);
    waitState.current = { idx: 0, got: new Set() };
  };

  // ---- Recording: a bar of clicks, then what is played lands on the chosen track. ----
  const rec = useRef<{ open: Map<number, number>; notes: PNote[] } | null>(null);
  const record = async () => {
    const p = player.current!;
    if (recording) {
      // Keys still held when recording stops end here.
      const r = rec.current;
      if (r) for (const [midi, start] of r.open) r.notes.push({ midi, start, dur: Math.max(0.1, p.beat() - start), track: track.id });
      p.pause();
      p.setOpenEnded(false);
      setPlaying(false);
      setRecording(false);
      const taken = rec.current?.notes ?? [];
      rec.current = null;
      if (taken.length) {
        const add = snap ? quantise(taken) : taken;
        setScore((s) => ({ ...s, notes: [...s.notes, ...add] }));
        toast(`Recorded ${add.length} note${add.length === 1 ? '' : 's'} on ${track.name}`);
      } else toast('Nothing was recorded');
      return;
    }
    await loadVoices(score);
    rec.current = { open: new Map(), notes: [] };
    setMode('listen');
    setRecording(true);
    const from = Math.max(0, Math.min(p.beat(), end));
    // Count in from a bar before: the player's clock starts negative and records from beat 0.
    p.setOpenEnded(true);
    p.play(from - bar);
    setPlaying(true);
  };

  // ---- Playing the virtual instrument (pointer, computer keys or a MIDI keyboard). ----
  const holds = useRef(new Map<number, { stop: () => void }>());
  const press = useCallback(
    (midi: number, pos?: { string: number; fret: number }) => {
      holds.current.get(midi)?.stop();
      holds.current.set(midi, holdNote(midi, { voice: track.voice }));
      const colour = trackColour(score.tracks.findIndex((t) => t.id === track.id));
      setHeld((h) => new Map(h).set(midi, colour));
      if (pos) setNeckLit((l) => new Map(l).set(`${pos.string}:${pos.fret}`, colour));
      const p = player.current!;
      const b = p.beat();
      if (rec.current && b >= -0.25) rec.current.open.set(midi, Math.max(0, b));
      if (mode === 'wait' && playing) {
        const w = waitState.current;
        const g = groups[w.idx];
        // A note may be played a little early, as long as it is the next one wanted.
        if (g && g.midis.has(midi) && b >= g.start - 0.5) {
          w.got.add(midi);
          setTally((t) => (t ? { ...t, hit: t.hit + 1 } : t));
          if ([...g.midis].every((m) => w.got.has(m))) {
            w.idx++;
            w.got = new Set();
            setWaiting(null);
            if (!p.playing()) p.play(g.start);
          }
        } else setTally((t) => (t ? { ...t, miss: t.miss + 1 } : t));
      } else if (mode === 'along' && playing) {
        // Within a sixth of a second of a note the learner owes counts as a hit.
        const tol = (0.17 * score.bpm * speed) / 60;
        const n = score.notes.find((x) => practise.has(x.track) && x.midi === midi && !hitState.current.has(x) && Math.abs(x.start - b) <= tol);
        if (n) hitState.current.add(n);
        setTally((t) => (t ? (n ? { ...t, hit: t.hit + 1 } : { ...t, miss: t.miss + 1 }) : t));
      }
    },
    [track, score, mode, playing, groups, practise, speed],
  );
  const release = useCallback(
    (midi: number, pos?: { string: number; fret: number }) => {
      holds.current.get(midi)?.stop();
      holds.current.delete(midi);
      setHeld((h) => {
        const n = new Map(h);
        n.delete(midi);
        return n;
      });
      if (pos)
        setNeckLit((l) => {
          const n = new Map(l);
          n.delete(`${pos.string}:${pos.fret}`);
          return n;
        });
      const r = rec.current;
      const start = r?.open.get(midi);
      if (r && start !== undefined) {
        r.open.delete(midi);
        const b = player.current!.beat();
        r.notes.push({ midi, start, dur: Math.max(0.1, b - start), track: track.id, ...(pos ? { string: pos.string, fret: pos.fret } : {}) });
      }
    },
    [track],
  );

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    const down = new Set<string>();
    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'z') return setOctave((o) => Math.max(1, o - 1));
      if (k === 'x') return setOctave((o) => Math.min(7, o + 1));
      const i = KEYMAP.indexOf(k);
      if (i < 0) return;
      e.preventDefault();
      down.add(k);
      press((octave + 1) * 12 + i);
    };
    const onUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const i = KEYMAP.indexOf(k);
      if (i < 0 || !down.has(k)) return;
      down.delete(k);
      release((octave + 1) * 12 + i);
    };
    // Only while the Playground is on screen.
    const root = document.getElementById('playground');
    if (!root || root.closest('[hidden]')) return;
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [press, release, octave]);

  const [midiOn, setMidiOn] = useState(false);
  const connectMidi = async () => {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<MIDIAccess> };
    if (!nav.requestMIDIAccess) return toast('This browser cannot read a MIDI keyboard. Try Chrome or Edge.');
    try {
      const access = await nav.requestMIDIAccess();
      let n = 0;
      access.inputs.forEach((input) => {
        n++;
        input.onmidimessage = (m) => {
          const [st, note, vel] = m.data ?? [];
          if ((st & 0xf0) === 0x90 && vel > 0) pressRef.current(note);
          else if ((st & 0xf0) === 0x80 || ((st & 0xf0) === 0x90 && vel === 0)) releaseRef.current(note);
        };
      });
      setMidiOn(n > 0);
      toast(n ? `Listening to ${n} MIDI keyboard${n === 1 ? '' : 's'}` : 'No MIDI keyboard found. Plug one in and try again.');
    } catch {
      toast('MIDI access was not allowed.');
    }
  };
  const pressRef = useRef(press);
  const releaseRef = useRef(release);
  pressRef.current = press;
  releaseRef.current = release;

  // ---- Score and track edits ----
  const updateTrack = (id: number, patch: Partial<Track>) => setScore((s) => ({ ...s, tracks: s.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const addTrack = () => {
    const id = Math.max(...score.tracks.map((t) => t.id)) + 1;
    setScore((s) => ({ ...s, tracks: [...s.tracks, { id, name: `Track ${id + 1}`, voice: track.voice, instrument: track.instrument, tuning: track.tuning }] }));
    setTrackId(id);
  };
  const removeTrack = (id: number) => {
    if (score.tracks.length < 2) return;
    const name = score.tracks.find((t) => t.id === id)?.name;
    const before = score;
    setScore((s) => ({ ...s, tracks: s.tracks.filter((t) => t.id !== id), notes: s.notes.filter((n) => n.track !== id) }));
    if (trackId === id) setTrackId(score.tracks.find((t) => t.id !== id)!.id);
    toast(`Removed ${name}`, { label: 'Undo', run: () => setScoreState(before) });
  };
  const openScore = (s: Score) => {
    player.current?.pause();
    setPlaying(false);
    setRecording(false);
    const copy = structuredClone(s);
    setScoreState(copy);
    setTrackId(copy.tracks[0].id);
    setPractise(new Set([copy.tracks[0].id]));
    setTally(null);
    setWaiting(null);
    player.current?.setScore(copy);
    player.current?.play(0);
    player.current?.pause();
    void loadVoices(copy);
  };
  const save = () => {
    const list = [score, ...saved.filter((x) => x.title !== score.title)];
    setSaved(list);
    saveScores(list);
    toast(`Saved "${score.title}"`);
  };
  const exportFile = () => {
    const blob = new Blob([JSON.stringify(score, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${score.title.replace(/[^\w\- ]+/g, '').trim() || 'score'}.fretboard.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = async (f: File) => {
    try {
      const data = JSON.parse(await f.text());
      if (!isScore(data)) throw new Error('not a score');
      openScore(data);
      toast(`Opened "${data.title}"`);
    } catch {
      toast('That file is not a Playground score.');
    }
  };

  const keyCount = whiteCount(range[0], range[1]);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(800);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStageW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);
  const keyW = Math.max(16, Math.min(40, stageW / keyCount));

  // Keys lit by playback: what sounds now, in its track's colour, refreshed every frame.
  const [playLit, setPlayLit] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    if (!playing) return setPlayLit(new Map());
    let raf = 0;
    let last = '';
    const tick = () => {
      const b = beat();
      const m = new Map<number, string>();
      for (const n of score.notes) if (n.start <= b && b < n.start + n.dur - 0.03 && !score.tracks.find((t) => t.id === n.track)?.muted) m.set(n.midi, trackColour(score.tracks.findIndex((t) => t.id === n.track)));
      const sig = [...m.keys()].join(',');
      if (sig !== last) {
        last = sig;
        setPlayLit(m);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, score, beat]);
  const lit = useMemo(() => {
    const m = new Map<number, string | true>(playLit);
    for (const [k, c] of held) m.set(k, c);
    if (waiting) for (const k of waiting) if (!m.has(k)) m.set(k, '#7cf3c8');
    return m;
  }, [playLit, held, waiting]);

  const isKeys = !trackInst || trackInst.family === 'keyboard';
  const stageScore = score;

  return (
    <section id="playground" className="pg" aria-labelledby="pg-title">
      <div className="pg__head">
        <label className="pg__title">
          <span className="sr-only">Score title</span>
          <input id="pg-title" className="pg__titleinput" value={score.title} maxLength={80} onChange={(e) => setScore((s) => ({ ...s, title: e.target.value }))} />
        </label>
        <div className="pg__files">
          <label className="field field--inline">
            <span className="sr-only">Open a piece</span>
            <select
              className="select select--sm"
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'new') openScore(emptyScore(track.voice, track.instrument, track.tuning));
                else if (v.startsWith('p:')) openScore(PIECES.find((p) => p.id === v.slice(2))!.score);
                else if (v.startsWith('s:')) openScore(saved[Number(v.slice(2))]);
              }}
            >
              <option value="" disabled>
                Open…
              </option>
              <option value="new">New empty score</option>
              <optgroup label="Pieces to learn">
                {PIECES.map((p) => (
                  <option key={p.id} value={`p:${p.id}`}>
                    {p.title} ({p.level})
                  </option>
                ))}
              </optgroup>
              {saved.length > 0 && (
                <optgroup label="My scores">
                  {saved.map((s, i) => (
                    <option key={i} value={`s:${i}`}>
                      {s.title}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <button className="btn btn--ghost btn--sm" onClick={save}>
            Save
          </button>
          <button className="btn btn--ghost btn--sm" onClick={exportFile}>
            Download
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </div>
      </div>

      <div className="pg__transport" role="group" aria-label="Playback">
        <button className="btn btn--primary pg__play" onClick={play} disabled={recording || loading} aria-label={playing && !recording ? 'Pause' : 'Play'}>
          {loading ? 'Loading sounds…' : waiting ? 'Pause' : playing && !recording ? 'Pause' : 'Play'}
        </button>
        <button className="btn btn--ghost" onClick={rewind} aria-label="Back to the start">
          ⏮
        </button>
        <button className={`btn ${recording ? 'btn--rec' : 'btn--ghost'}`} onClick={record} aria-pressed={recording}>
          {recording ? 'Stop recording' : 'Record'}
        </button>
        <label className="field field--inline">
          <span className="field__label">Tempo</span>
          <input className="input input--num" type="number" min={30} max={240} value={score.bpm} onChange={(e) => setScore((s) => ({ ...s, bpm: Math.max(30, Math.min(240, Number(e.target.value) || 90)) }))} />
        </label>
        <label className="field field--inline">
          <span className="field__label">Speed</span>
          <select className="select select--sm" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {[0.5, 0.75, 1, 1.25].map((x) => (
              <option key={x} value={x}>
                {Math.round(x * 100)}%
              </option>
            ))}
          </select>
        </label>
        <label className="field field--inline">
          <span className="field__label">Time</span>
          <select className="select select--sm" value={score.meter.join('/')} onChange={(e) => setScore((s) => ({ ...s, meter: e.target.value.split('/').map(Number) as [number, number] }))}>
            {METERS.map((m) => (
              <option key={m.join('/')} value={m.join('/')}>
                {m.join('/')}
              </option>
            ))}
          </select>
        </label>
        <label className="field--check pg__check">
          <input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} /> Click
        </label>
        <label className="field--check pg__check">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
        </label>
      </div>

      <div className="pg__practice" role="group" aria-label="Practice">
        <div className="seg seg--quiet" role="radiogroup" aria-label="How to play along">
          {(
            [
              ['listen', 'Listen'],
              ['along', 'Play along'],
              ['wait', 'Wait for me'],
            ] as const
          ).map(([m, l]) => (
            <button key={m} role="radio" aria-checked={mode === m} className="seg__item" onClick={() => setMode(m)}>
              {l}
            </button>
          ))}
        </div>
        {practising && (
          <span className="pg__hands">
            You play:
            {score.tracks.map((t) => (
              <label key={t.id} className="field--check pg__check">
                <input
                  type="checkbox"
                  checked={practise.has(t.id)}
                  onChange={(e) =>
                    setPractise((p) => {
                      const n = new Set(p);
                      if (e.target.checked) n.add(t.id);
                      else n.delete(t.id);
                      return n;
                    })
                  }
                />{' '}
                <span className="pg__swatch" style={{ background: trackColour(score.tracks.indexOf(t)) }} aria-hidden /> {t.name}
              </label>
            ))}
          </span>
        )}
        {tally && (
          <span className="pg__tally" aria-live="polite">
            {tally.hit} of {tally.total} notes{tally.miss ? `, ${tally.miss} missed` : ''}
          </span>
        )}
        {waiting && <span className="pg__waiting" aria-live="polite">Play the lit key{waiting.length > 1 ? 's' : ''} to go on</span>}
      </div>

      <div className="seg pg__views" role="tablist" aria-label="Playground view">
        {(
          [
            ['stage', 'Falling notes'],
            ['grid', 'Note grid'],
            ['write', trackInst && trackInst.family !== 'keyboard' ? 'Write tab or notes' : 'Write notes'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={view === v} className="seg__item" onClick={() => setView(v)}>
            {l}
          </button>
        ))}
      </div>

      <div ref={stageRef} className="pg__body">
        {view === 'stage' && (
          <div className="pg__stage">
            <div className="pg__stagescroll">
              <FallingNotes score={stageScore} beat={beat} lo={range[0]} hi={range[1]} keyWidth={keyW} height={300} dim={practising ? practise : undefined} held={() => held.keys()} />
              <Keyboard lo={range[0]} hi={range[1]} keyWidth={keyW} height={120} lit={lit} accidentals={state.accidentals} label="Keyboard to play" onPress={(m) => press(m)} onRelease={(m) => release(m)} />
            </div>
            {score.notes.length === 0 && <p className="pg__empty">Nothing written yet. Press Record and play the keys, or write notes in the other views.</p>}
          </div>
        )}
        {view === 'grid' && (
          <>
            <div className="pg__gridbar">
              <span className="field__label">New note length</span>
              <div className="seg seg--quiet" role="radiogroup" aria-label="New note length">
                {LENGTHS.map(([b, l]) => (
                  <button key={b} role="radio" aria-checked={noteLen === b} className="seg__item" onClick={() => setNoteLen(b)}>
                    {l}
                  </button>
                ))}
              </div>
            </div>
            <PianoRoll
              score={score}
              track={track.id}
              lo={Math.min(range[0], ...(isKeys ? [] : [getTuning(track.instrument, track.tuning).strings[0] ?? range[0]]))}
              hi={range[1]}
              length={noteLen}
              beat={beat}
              onChange={(notes) => setScore((s) => ({ ...s, notes }))}
              onAudition={(m) => playNote(m, { voice: track.voice, duration: 0.4 })}
            />
          </>
        )}
        {view === 'write' && <WriteView key={`${track.id}-${score.title}`} score={score} track={track} onApply={(notes) => setScore((s) => ({ ...s, notes: [...s.notes.filter((n) => n.track !== track.id), ...notes] }))} />}
      </div>

      {(view !== 'stage' || !isKeys) && (
        <div className="pg__instrument">
          <h2 className="section-h">
            Play {track.name} on the {trackInst?.name.toLowerCase() ?? 'keys'}
          </h2>
          {isKeys ? (
            <Keyboard lo={range[0]} hi={range[1]} lit={lit} accidentals={state.accidentals} height={130} label="Keyboard to play" onPress={(m) => press(m)} onRelease={(m) => release(m)} />
          ) : (
            <PlayNeck
              instrument={track.instrument}
              tuning={track.tuning}
              frets={trackInst?.family === 'bowed' ? 9 : 12}
              accidentals={state.accidentals}
              lit={neckLit}
              onPress={(m, s, f) => press(m, { string: s, fret: f })}
              onRelease={(m, s, f) => release(m, { string: s, fret: f })}
            />
          )}
        </div>
      )}
      <div className="pg__tracks" role="list" aria-label="Tracks">
        {score.tracks.map((t, i) => (
          <div key={t.id} role="listitem" className={t.id === track.id ? 'pg__track pg__track--on' : 'pg__track'}>
            <button className="pg__trackpick" aria-pressed={t.id === track.id} onClick={() => setTrackId(t.id)} aria-label={`Edit ${t.name}`}>
              <span className="pg__swatch" style={{ background: trackColour(i) }} aria-hidden />
            </button>
            <input className="input pg__trackname" value={t.name} maxLength={30} aria-label="Track name" onChange={(e) => updateTrack(t.id, { name: e.target.value })} onFocus={() => setTrackId(t.id)} />
            <select
              className="select select--sm"
              aria-label={`${t.name} instrument`}
              value={t.instrument}
              onChange={(e) => {
                const inst = INSTRUMENT_BY_ID.get(e.target.value as never)!;
                updateTrack(t.id, { instrument: inst.id, tuning: inst.tunings[0].id, voice: inst.voice });
                void loadVoice(inst.voice);
              }}
            >
              {INSTRUMENTS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <select
              className="select select--sm"
              aria-label={`${t.name} sound`}
              value={t.voice}
              onChange={(e) => {
                updateTrack(t.id, { voice: e.target.value });
                void loadVoice(e.target.value);
              }}
            >
              {FAMILIES.map(([fam, label]) => (
                <optgroup key={fam} label={label}>
                  {VOICES.filter((v) => v.family === fam).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <label className="field--check pg__check">
              <input type="checkbox" checked={!t.muted} onChange={(e) => updateTrack(t.id, { muted: !e.target.checked })} /> On
            </label>
            <span className="pg__count">{score.notes.filter((n) => n.track === t.id).length} notes</span>
            <button className="link" onClick={() => setScore((s) => ({ ...s, notes: s.notes.filter((n) => n.track !== t.id) }))}>
              Clear
            </button>
            {score.tracks.length > 1 && (
              <button className="link" onClick={() => removeTrack(t.id)}>
                Remove
              </button>
            )}
          </div>
        ))}
        <button className="btn btn--ghost btn--sm" onClick={addTrack}>
          Add track
        </button>
      </div>

      <p className="pg__hint">
        Computer keys play too: A to ; are the white keys from C{octave}, W E T Y U O P the black keys; Z and X change octave.{' '}
        <label className="field--check pg__check">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap recordings to sixteenths
        </label>{' '}
        <button className="link" onClick={connectMidi}>
          {midiOn ? 'MIDI keyboard connected' : 'Use a MIDI keyboard'}
        </button>
      </p>
    </section>
  );
}

/**
 * Text for one track: notes for any instrument ("C4 E4:0.5 C4+E4+G4:2"), and for a string
 * instrument ASCII tab as well. What is there now is shown written out; edits apply on request.
 */
function WriteView({ score, track, onApply }: { score: Score; track: Track; onApply: (notes: PNote[]) => void }) {
  const inst = INSTRUMENT_BY_ID.get(track.instrument as never);
  const strings = inst && inst.family !== 'keyboard';
  const mine = score.notes.filter((n) => n.track === track.id);
  const [kind, setKind] = useState<'notes' | 'tab'>(strings ? 'tab' : 'notes');
  const [text, setText] = useState(() => (kind === 'tab' ? tabOf(mine, track.instrument, track.tuning, score.meter) : noteText(mine, score.meter)));
  const [error, setError] = useState<string | null>(null);
  const { toast } = useShell();
  const switchKind = (k: 'notes' | 'tab') => {
    setKind(k);
    setText(k === 'tab' ? tabOf(mine, track.instrument, track.tuning, score.meter) : noteText(mine, score.meter));
    setError(null);
  };
  const apply = () => {
    const r = kind === 'tab' ? readTabText(text, getTuning(track.instrument, track.tuning), score.meter, track.id) : readNoteText(text, track.id);
    if ('error' in r) return setError(r.error);
    setError(null);
    onApply(r.notes);
    toast(`${track.name}: ${r.notes.length} notes`);
  };
  const tuning = getTuning(track.instrument, track.tuning);
  return (
    <div className="pg__write">
      {strings && (
        <div className="seg seg--quiet" role="radiogroup" aria-label="Write as">
          <button role="radio" aria-checked={kind === 'tab'} className="seg__item" onClick={() => switchKind('tab')}>
            Tab
          </button>
          <button role="radio" aria-checked={kind === 'notes'} className="seg__item" onClick={() => switchKind('notes')}>
            Notes
          </button>
        </div>
      )}
      <label className="field">
        <span className="field__label">
          {kind === 'tab'
            ? `${tuning.strings.length} lines, highest string first (${tuning.name}). Numbers are frets; spacing sets the timing.`
            : 'Pitch and octave, then a length in beats: C4 D4:0.5 E4:2. Join a chord with + (C4+E4+G4), r:1 is a rest, | marks a bar.'}
        </span>
        <textarea className="input pg__text" rows={kind === 'tab' ? tuning.strings.length + 2 : 6} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error} aria-describedby={error ? 'pg-write-err' : undefined} />
      </label>
      {error && (
        <p id="pg-write-err" className="pg__error" role="alert">
          {error}
        </p>
      )}
      <div className="pg__writebar">
        <button className="btn btn--primary btn--sm" onClick={apply}>
          Use this for {track.name}
        </button>
        <button className="btn btn--ghost btn--sm" onClick={() => navigator.clipboard?.writeText(text).then(() => toast('Copied'))}>
          Copy
        </button>
      </div>
    </div>
  );
}
