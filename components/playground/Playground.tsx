'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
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
  rangeFor,
  readTabText,
  CURRENT_KEY,
  OPEN_EVENT,
  saveScores,
  scoreEnd,
  tabOf,
  trackColour,
  type PNote,
  type Score,
  type Track,
} from '@/lib/playground/score';
import { pianoChord, whiteCount } from '@/lib/theory/piano';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { parseChordSymbol } from '@/lib/theory/chords';
import { findVoicings } from '@/lib/theory/voicings';
import { CHORD_KEYS, KEYS_LAYOUT, STRING_ROWS, defaultMode, defaultTop, keyCap, keysNote, padChord, stringsPlace, type TypingMode } from '@/lib/playground/typing';
import { Keyboard } from '../Keyboard';
import { useWorkbench } from '../state';
import { useShell } from '../shell';
import { FallingNotes } from './FallingNotes';
import { PianoRoll } from './PianoRoll';
import { PlayNeck } from './PlayNeck';

type View = 'stage' | 'grid' | 'write';
type Mode = 'listen' | 'along' | 'wait';

const FAMILIES: [VoiceFamily, string][] = [
  ['plucked', 'Plucked strings'],
  ['keys', 'Keyboards'],
  ['bowed', 'Bowed strings'],
  ['wind', 'Wind and brass'],
  ['percussion', 'Tuned percussion'],
];
// Computer keys as a piano: the home row is white keys from C, the row above the black keys.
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
  const [noteNames, setNoteNames] = useState(false);
  const [fullKeys, setFullKeys] = useState(false);
  const range = useMemo<[number, number]>(() => (fullKeys ? [21, 108] : rangeFor(score.notes)), [score.notes, fullKeys]);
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
  const sustained = useRef(new Set<number>());
  const [velocity, setVelocity] = useState(0.8);
  const velocityRef = useRef(velocity);
  velocityRef.current = velocity;
  const [sustain, setSustain] = useState(false);
  const sustainRef = useRef(false);
  const pedal = useCallback((on: boolean) => {
    sustainRef.current = on;
    setSustain(on);
    if (!on) {
      for (const m of sustained.current) {
        holds.current.get(m)?.stop();
        holds.current.delete(m);
      }
      sustained.current.clear();
    }
  }, []);
  const press = useCallback(
    (midi: number, pos?: { string: number; fret: number }) => {
      holds.current.get(midi)?.stop();
      sustained.current.delete(midi);
      holds.current.set(midi, holdNote(midi, { voice: track.voice, gain: velocityRef.current }));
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
      // With the sustain pedal down (Space) the note rings on until the pedal comes up.
      if (sustainRef.current) sustained.current.add(midi);
      else {
        holds.current.get(midi)?.stop();
        holds.current.delete(midi);
      }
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

  // ---- The computer keyboard as an instrument: musical typing, strings by rows, or chord pads. ----
  const tuningNow = getTuning(track.instrument, track.tuning);
  const stringCount = tuningNow.strings.length;
  const [typeMode, setTypeMode] = useState<TypingMode>('keys');
  const [topString, setTopString] = useState(3);
  const [padKey, setPadKey] = useState(0);
  // A new instrument on the track picks the mode its players would expect.
  useEffect(() => {
    setTypeMode(defaultMode(trackInst?.family, track.instrument));
    setTopString(defaultTop(getTuning(track.instrument, track.tuning).strings.length));
  }, [track.instrument, track.tuning, trackInst?.family]);
  const padNotes = useCallback(
    (code: string, seventh: boolean): number[] => {
      const pad = padChord(code, padKey, seventh);
      if (!pad) return [];
      const symbol = pad.symbol.replace('♭', 'b').replace('♯', '#');
      const chord = parseChordSymbol(symbol);
      // Fretted instruments strum a real shape; everything else plays the chord around middle C.
      if (chord && stringCount && (track.instrument === 'guitar' || track.instrument === 'ukulele')) {
        const v = findVoicings(chord, tuningNow, { limit: 1, maxFret: 5 })[0];
        if (v) return v.frets.map((f, i) => (f === null ? null : tuningNow.strings[i] + f)).filter((m): m is number => m !== null);
      }
      const base = trackInst?.family === 'bowed' || track.instrument.startsWith('bass') ? -12 : 0;
      return pianoChord(pad.tones.map((t) => (pad.root + t) % 12), pad.root, 0).map((m) => m + base);
    },
    [padKey, stringCount, track.instrument, trackInst?.family, tuningNow],
  );
  const padDown = useRef(new Map<string, number[]>());
  const playPad = useCallback(
    (code: string, seventh: boolean) => {
      const midis = padNotes(code, seventh);
      padDown.current.set(code, midis);
      // A quick strum, low string to high, like a pick across the strings.
      midis.forEach((m, i) => (i ? setTimeout(() => padDown.current.get(code)?.includes(m) && press(m), i * 18) : press(m)));
    },
    [padNotes, press],
  );
  const stopPad = useCallback(
    (code: string) => {
      const midis = padDown.current.get(code) ?? [];
      padDown.current.delete(code);
      for (const m of midis) release(m);
    },
    [release],
  );

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
    const onScreen = () => {
      const root = document.getElementById('playground');
      return !!root && !root.closest('[hidden]');
    };
    const down = new Map<string, { midi?: number; pos?: { string: number; fret: number }; pad?: boolean }>();
    const onDown = (e: KeyboardEvent) => {
      if (!onScreen() || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.repeat) {
        if (down.has(e.code) || e.code === 'Space') e.preventDefault();
        return;
      }
      const code = e.code;
      if (typeMode === 'keys') {
        if (code === 'KeyZ') return setOctave((o) => Math.max(1, o - 1));
        if (code === 'KeyX') return setOctave((o) => Math.min(7, o + 1));
        if (code === 'KeyC') return setVelocity((v) => Math.max(0.2, Math.round((v - 0.2) * 10) / 10));
        if (code === 'KeyV') return setVelocity((v) => Math.min(1, Math.round((v + 0.2) * 10) / 10));
        if (code === 'Space') {
          e.preventDefault();
          return pedal(true);
        }
        const midi = keysNote(code, octave);
        if (midi === null) return;
        e.preventDefault();
        down.set(code, { midi });
        press(midi);
      } else if (typeMode === 'strings') {
        if (code === 'ArrowUp' || code === 'ArrowDown') {
          e.preventDefault();
          return setTopString((t) => Math.max(Math.min(3, stringCount - 1), Math.min(stringCount - 1, t + (code === 'ArrowUp' ? 1 : -1))));
        }
        const pos = stringsPlace(code, stringCount, topString);
        if (!pos) return;
        e.preventDefault();
        const midi = tuningNow.strings[pos.string] + pos.fret;
        // One note per string, as on a real instrument: a new fret replaces the last one on that string.
        for (const [c, d] of down) if (d.pos?.string === pos.string) {
          release(d.midi!, d.pos);
          down.delete(c);
        }
        down.set(code, { midi, pos });
        press(midi, pos);
      } else {
        if (!CHORD_KEYS.includes(code)) return;
        e.preventDefault();
        down.set(code, { pad: true });
        playPad(code, e.shiftKey);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && sustainRef.current) return pedal(false);
      const d = down.get(e.code);
      if (!d) return;
      down.delete(e.code);
      if (d.pad) stopPad(e.code);
      else if (d.midi !== undefined) release(d.midi, d.pos);
    };
    // Letting go of everything when the window loses focus, so no note hangs.
    const onBlur = () => {
      for (const [c, d] of down) {
        if (d.pad) stopPad(c);
        else if (d.midi !== undefined) release(d.midi, d.pos);
      }
      down.clear();
      pedal(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      onBlur();
    };
  }, [press, release, octave, typeMode, topString, stringCount, tuningNow, playPad, stopPad, pedal]);

  // What the screen prints on keys and pads for the current mode.
  const keyCaps = useMemo(() => {
    if (typeMode !== 'keys') return undefined;
    const m = new Map<number, string>();
    for (const code of Object.keys(KEYS_LAYOUT)) m.set(keysNote(code, octave)!, keyCap(code));
    return m;
  }, [typeMode, octave]);
  const neckCaps = useMemo(() => {
    if (typeMode !== 'strings') return undefined;
    const m = new Map<string, string>();
    STRING_ROWS.forEach((row, r) => row.forEach((code, f) => {
      const sIdx = topString - r;
      if (sIdx >= 0 && sIdx < stringCount) m.set(`${sIdx}:${f}`, keyCap(code));
    }));
    return m;
  }, [typeMode, topString, stringCount]);
  const pads = useMemo(() => CHORD_KEYS.map((code) => ({ code, ...padChord(code, padKey)! })), [padKey]);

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
  // A coach card or a piece button can hand the Playground a score to open.
  const openRef = useRef(openScore);
  openRef.current = openScore;
  useEffect(() => {
    const on = (e: Event) => {
      const s = (e as CustomEvent).detail;
      if (isScore(s)) openRef.current(s);
    };
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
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
              <FallingNotes score={stageScore} beat={beat} lo={range[0]} hi={range[1]} keyWidth={keyW} height={300} dim={practising ? practise : undefined} held={() => held.keys()} names={noteNames ? (m) => noteLabel(noteFromPc(mod12(m), state.accidentals)) : undefined} />
              <Keyboard lo={range[0]} hi={range[1]} keyWidth={keyW} height={120} lit={lit} accidentals={state.accidentals} label="Keyboard to play" keyCaps={isKeys ? keyCaps : undefined} onPress={(m) => press(m)} onRelease={(m) => release(m)} />
            </div>
            <div className="pg__stagebar">
              <label className="field--check pg__check pg__check--dark">
                <input type="checkbox" checked={noteNames} onChange={(e) => setNoteNames(e.target.checked)} /> Note names
              </label>
              <label className="field--check pg__check pg__check--dark">
                <input type="checkbox" checked={fullKeys} onChange={(e) => setFullKeys(e.target.checked)} /> All 88 keys
              </label>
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
            {track.name.toLowerCase() === trackInst?.name.toLowerCase() ? `Play the ${track.name.toLowerCase()}` : `Play ${track.name} on the ${trackInst?.name.toLowerCase() ?? 'keys'}`}
          </h2>
          {isKeys ? (
            <Keyboard lo={range[0]} hi={range[1]} lit={lit} accidentals={state.accidentals} height={130} label="Keyboard to play" keyCaps={keyCaps} onPress={(m) => press(m)} onRelease={(m) => release(m)} />
          ) : (
            <PlayNeck
              instrument={track.instrument}
              tuning={track.tuning}
              frets={trackInst?.family === 'bowed' ? 9 : 12}
              accidentals={state.accidentals}
              lit={neckLit}
              labels={neckCaps}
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

      <section className="pg__keys" aria-labelledby="pg-keys-h">
        <div className="pg__keyshead">
          <h2 id="pg-keys-h" className="section-h">
            Play from your keyboard
          </h2>
          <div className="seg seg--quiet" role="radiogroup" aria-label="Keyboard play mode">
            {(
              [
                ['keys', 'Piano keys'],
                ...(stringCount ? ([['strings', 'Strings by rows']] as const) : []),
                ['chords', 'Chord pads'],
              ] as const
            ).map(([m, l]) => (
              <button key={m} role="radio" aria-checked={typeMode === m} className="seg__item" onClick={() => setTypeMode(m)}>
                {l}
              </button>
            ))}
          </div>
          <label className="field field--inline">
            <span className="field__label">Sound</span>
            <select
              className="select select--sm"
              value={track.voice}
              onChange={(e) => {
                updateTrack(track.id, { voice: e.target.value });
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
          </label>
        </div>
        {typeMode === 'keys' && (
          <div className="pg__keysrow">
            <p className="pg__how">
              <kbd>A</kbd> to <kbd>&apos;</kbd> are the white keys from C{octave}, <kbd>W</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd> <kbd>U</kbd> <kbd>O</kbd> <kbd>P</kbd> the black keys. Hold <kbd>Space</kbd> to sustain.
            </p>
            <span className="pg__ctl">
              Octave
              <button className="icon-btn icon-btn--sm" aria-label="Octave down (Z)" onClick={() => setOctave((o) => Math.max(1, o - 1))}>
                −
              </button>
              <span className="pg__val">C{octave}</span>
              <button className="icon-btn icon-btn--sm" aria-label="Octave up (X)" onClick={() => setOctave((o) => Math.min(7, o + 1))}>
                +
              </button>
              <kbd>Z</kbd>
              <kbd>X</kbd>
            </span>
            <label className="pg__ctl">
              Velocity
              <input type="range" min={0.2} max={1} step={0.1} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} aria-valuetext={`${Math.round(velocity * 100)}%`} />
              <kbd>C</kbd>
              <kbd>V</kbd>
            </label>
            <span className={sustain ? 'pg__pedal pg__pedal--on' : 'pg__pedal'} aria-live="polite">
              {sustain ? 'Sustain on' : 'Sustain off'}
            </span>
          </div>
        )}
        {typeMode === 'strings' && (
          <div className="pg__keysrow">
            <p className="pg__how">
              Each row of keys is a string, the number row the highest: keys along a row are {trackInst?.family === 'bowed' ? 'semitones above the open string' : 'frets'} 0, 1, 2 … From the number row down:{' '}
              {Array.from({ length: Math.min(4, topString + 1) }, (_, r) => noteLabel(noteFromPc(mod12(tuningNow.strings[topString - r]), state.accidentals))).join(', ')} strings.
              {stringCount > 4 && ' Arrow up and down move to other strings.'}
            </p>
            {stringCount > 4 && (
              <span className="pg__ctl">
                <button className="icon-btn icon-btn--sm" aria-label="Higher strings (arrow up)" onClick={() => setTopString((t) => Math.min(stringCount - 1, t + 1))}>
                  ↑
                </button>
                <button className="icon-btn icon-btn--sm" aria-label="Lower strings (arrow down)" onClick={() => setTopString((t) => Math.max(3, t - 1))}>
                  ↓
                </button>
              </span>
            )}
          </div>
        )}
        {typeMode === 'chords' && (
          <div className="pg__keysrow">
            <label className="field field--inline">
              <span className="field__label">Key</span>
              <select className="select select--sm" value={padKey} onChange={(e) => setPadKey(Number(e.target.value))}>
                {[0, 7, 2, 9, 4, 5, 10, 3].map((k) => (
                  <option key={k} value={k}>
                    {['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][k]} major
                  </option>
                ))}
              </select>
            </label>
            <div className="pg__pads" role="group" aria-label="Chord pads">
              {pads.map((p) => (
                <button
                  key={p.code}
                  className="pg__pad"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    playPad(p.code, e.shiftKey);
                  }}
                  onPointerUp={() => stopPad(p.code)}
                  onPointerLeave={() => padDown.current.has(p.code) && stopPad(p.code)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) playPad(p.code, e.shiftKey);
                  }}
                  onKeyUp={(e) => (e.key === 'Enter' || e.key === ' ') && stopPad(p.code)}
                >
                  <span className="pg__padname">{p.symbol}</span>
                  <span className="pg__padnum">{p.numeral}</span>
                  <kbd>{keyCap(p.code)}</kbd>
                </button>
              ))}
            </div>
            <p className="pg__how">Number keys 1 to 7 play the chords of the key; hold Shift for the seventh chord.</p>
          </div>
        )}
        <p className="pg__hint">
          <label className="field--check pg__check">
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap recordings to sixteenths
          </label>{' '}
          <button className="link" onClick={connectMidi}>
            {midiOn ? 'MIDI keyboard connected' : 'Use a MIDI keyboard'}
          </button>
        </p>
      </section>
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
