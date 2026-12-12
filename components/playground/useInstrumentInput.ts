'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
import { holdNote } from '@/lib/audio/synth';
import { pianoChord } from '@/lib/theory/piano';
import { parseChordSymbol } from '@/lib/theory/chords';
import { findVoicings } from '@/lib/theory/voicings';
import { CHORD_KEYS, KEYS_LAYOUT, STRING_ROWS, defaultTop, keyCap, keysNote, padChord, stringsPlace } from '@/lib/playground/typing';

export type Surface = 'notes' | 'chords';
export interface Pos {
  string: number;
  fret: number;
}
export interface NoteEvent {
  midi: number;
  on: boolean;
  pos?: Pos;
}

interface Options {
  instrument: string;
  tuning: string;
  voice: string;
  /** Notes (keys or strings) or chord pads: decides what the computer keys do. */
  surface: Surface;
  /** Colour of the keys and pads the player lights. */
  colour?: string;
  /** Every note the player starts or stops, for recording or scoring. */
  onNote?: (e: NoteEvent) => void;
}

/**
 * Playing an instrument by touch, mouse, computer keyboard or a MIDI keyboard, in one place.
 *
 * Computer keys are read by position (KeyboardEvent.code), only while the Playground is on screen
 * and never while typing in a field. On a keyboard instrument they are musical typing (the A row
 * white keys, the row above black keys, Z/X octave, C/V velocity, Space sustain); on a string
 * instrument each row of keys is a string; with chord pads the number keys play chords. Every
 * held note is let go when the window loses focus, so nothing hangs.
 */
export function useInstrumentInput({ instrument, tuning, voice, surface, colour = '#ffd84a', onNote }: Options) {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const keys = !inst || inst.family === 'keyboard';
  const tuningNow = useMemo(() => getTuning(instrument, tuning), [instrument, tuning]);
  const stringCount = keys ? 0 : tuningNow.strings.length;

  const holds = useRef(new Map<number, { stop: () => void }>());
  const sustained = useRef(new Set<number>());
  const [held, setHeld] = useState<Map<number, string>>(new Map());
  const [neckLit, setNeckLit] = useState<Map<string, string>>(new Map());
  const [octave, setOctave] = useState(4);
  const [velocity, setVelocity] = useState(0.8);
  const [sustain, setSustain] = useState(false);
  const [topString, setTopString] = useState(() => defaultTop(getTuning(instrument, tuning).strings.length));
  const [padKey, setPadKey] = useState(0);
  const live = useRef({ voice, velocity, sustain: false, onNote, colour });
  live.current = { ...live.current, voice, velocity, onNote, colour };

  useEffect(() => setTopString(defaultTop(tuningNow.strings.length)), [tuningNow]);

  const press = useCallback((midi: number, pos?: Pos) => {
    const l = live.current;
    holds.current.get(midi)?.stop();
    sustained.current.delete(midi);
    holds.current.set(midi, holdNote(midi, { voice: l.voice, gain: l.velocity }));
    setHeld((h) => new Map(h).set(midi, l.colour));
    if (pos) setNeckLit((m) => new Map(m).set(`${pos.string}:${pos.fret}`, l.colour));
    l.onNote?.({ midi, on: true, pos });
  }, []);
  const release = useCallback((midi: number, pos?: Pos) => {
    // With the sustain pedal down the note rings on until the pedal comes up.
    if (live.current.sustain) sustained.current.add(midi);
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
      setNeckLit((m) => {
        const n = new Map(m);
        n.delete(`${pos.string}:${pos.fret}`);
        return n;
      });
    live.current.onNote?.({ midi, on: false, pos });
  }, []);
  const pedal = useCallback((on: boolean) => {
    live.current.sustain = on;
    setSustain(on);
    if (!on) {
      for (const m of sustained.current) {
        holds.current.get(m)?.stop();
        holds.current.delete(m);
      }
      sustained.current.clear();
    }
  }, []);

  // ---- Chord pads ----
  const padNotes = useCallback(
    (code: string, seventh: boolean): Array<{ midi: number; pos?: Pos }> => {
      const pad = padChord(code, padKey, seventh);
      if (!pad) return [];
      const chord = parseChordSymbol(pad.symbol.replace('♭', 'b').replace('♯', '#').replace('°', 'dim'));
      // Guitar and ukulele strum a real shape, low string to high; others play the chord in their range.
      if (chord && (instrument === 'guitar' || instrument === 'ukulele')) {
        const v = findVoicings(chord, tuningNow, { limit: 1, maxFret: 5 })[0];
        if (v) return v.frets.flatMap((f, s) => (f === null ? [] : [{ midi: tuningNow.strings[s] + f, pos: { string: s, fret: f } }]));
      }
      // Around middle C, moved down for the low instruments.
      const base = ({ violin: 12, cello: -12, bass4: -24, bass5: -24, guitar: -12 } as Record<string, number>)[instrument] ?? 0;
      return pianoChord(pad.tones.map((t) => (pad.root + t) % 12), pad.root, 0).map((m) => ({ midi: m + base }));
    },
    [padKey, instrument, tuningNow, inst?.family],
  );
  const padDown = useRef(new Map<string, Array<{ midi: number; pos?: Pos }>>());
  const timers = useRef<number[]>([]);
  const playPad = useCallback(
    (code: string, seventh = false) => {
      const notes = padNotes(code, seventh);
      padDown.current.set(code, notes);
      notes.forEach((n, i) => {
        const strike = () => {
          press(n.midi, n.pos);
          // A tap shorter than the strum still strums the whole chord: a string reached after the
          // pad came up rings briefly instead of being skipped.
          if (padDown.current.get(code) !== notes) timers.current.push(window.setTimeout(() => release(n.midi, n.pos), 250));
        };
        if (!i) strike();
        else timers.current.push(window.setTimeout(strike, i * 18));
      });
    },
    [padNotes, press, release],
  );
  const stopPad = useCallback(
    (code: string) => {
      const notes = padDown.current.get(code) ?? [];
      padDown.current.delete(code);
      for (const n of notes) release(n.midi, n.pos);
    },
    [release],
  );
  const pads = useMemo(() => CHORD_KEYS.map((code) => ({ code, ...padChord(code, padKey)! })), [padKey]);

  // ---- Computer keys ----
  const releaseAll = useRef<() => void>(() => {});
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable);
    const onScreen = () => {
      const root = document.getElementById('playground');
      return !!root && !root.closest('[hidden]');
    };
    const down = new Map<string, { midi?: number; pos?: Pos; pad?: boolean }>();
    const onDown = (e: KeyboardEvent) => {
      if (!onScreen() || typing(e) || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.repeat) {
        if (down.has(e.code) || e.code === 'Space') e.preventDefault();
        return;
      }
      const code = e.code;
      if (surface === 'chords') {
        if (!CHORD_KEYS.includes(code)) return;
        e.preventDefault();
        down.set(code, { pad: true });
        playPad(code, e.shiftKey);
        return;
      }
      if (keys) {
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
        return;
      }
      if (code === 'ArrowUp' || code === 'ArrowDown') {
        if (stringCount <= 4) return;
        e.preventDefault();
        return setTopString((t) => Math.max(3, Math.min(stringCount - 1, t + (code === 'ArrowUp' ? 1 : -1))));
      }
      const pos = stringsPlace(code, stringCount, topString);
      if (!pos) return;
      e.preventDefault();
      // One note per string, as on a real instrument: a new fret replaces the last one on that string.
      for (const [c, d] of down)
        if (d.pos?.string === pos.string) {
          release(d.midi!, d.pos);
          down.delete(c);
        }
      const midi = tuningNow.strings[pos.string] + pos.fret;
      down.set(code, { midi, pos });
      press(midi, pos);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && live.current.sustain) return pedal(false);
      const d = down.get(e.code);
      if (!d) return;
      down.delete(e.code);
      if (d.pad) stopPad(e.code);
      else if (d.midi !== undefined) release(d.midi, d.pos);
    };
    const all = () => {
      for (const [c, d] of down) {
        if (d.pad) stopPad(c);
        else if (d.midi !== undefined) release(d.midi, d.pos);
      }
      down.clear();
      pedal(false);
    };
    releaseAll.current = all;
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', all);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', all);
      all();
    };
  }, [surface, keys, octave, topString, stringCount, tuningNow, press, release, playPad, stopPad, pedal]);
  // Nothing rings on after the player leaves.
  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t);
      for (const h of holds.current.values()) h.stop();
      holds.current.clear();
    },
    [],
  );

  // ---- What the screen prints on keys and strings ----
  const keyCaps = useMemo(() => {
    if (surface !== 'notes' || !keys) return undefined;
    const m = new Map<number, string>();
    for (const code of Object.keys(KEYS_LAYOUT)) m.set(keysNote(code, octave)!, keyCap(code));
    return m;
  }, [surface, keys, octave]);
  const neckCaps = useMemo(() => {
    if (surface !== 'notes' || keys) return undefined;
    const m = new Map<string, string>();
    STRING_ROWS.forEach((row, r) =>
      row.forEach((code, f) => {
        const s = topString - r;
        if (s >= 0 && s < stringCount) m.set(`${s}:${f}`, keyCap(code));
      }),
    );
    return m;
  }, [surface, keys, topString, stringCount]);

  // ---- A MIDI keyboard (Chrome, Edge and Firefox; Safari has no Web MIDI) ----
  const [midiOn, setMidiOn] = useState(false);
  const pressRef = useRef(press);
  const releaseRef = useRef(release);
  pressRef.current = press;
  releaseRef.current = release;
  const connectMidi = useCallback(async (): Promise<string> => {
    const nav = navigator as Navigator & { requestMIDIAccess?: () => Promise<{ inputs: Map<string, { onmidimessage: ((m: { data?: Uint8Array }) => void) | null }> }> };
    if (!nav.requestMIDIAccess) return 'This browser cannot use a MIDI keyboard. Chrome, Edge and Firefox can.';
    try {
      const access = await nav.requestMIDIAccess();
      let n = 0;
      access.inputs.forEach((input) => {
        n++;
        input.onmidimessage = (m) => {
          const [st, note, vel] = m.data ?? [];
          if ((st & 0xf0) === 0x90 && vel > 0) pressRef.current(note);
          else if ((st & 0xf0) === 0x80 || ((st & 0xf0) === 0x90 && vel === 0)) releaseRef.current(note);
          else if ((st & 0xf0) === 0xb0 && note === 64) pedal(vel >= 64);
        };
      });
      setMidiOn(n > 0);
      return n ? `Listening to ${n} MIDI keyboard${n === 1 ? '' : 's'}` : 'No MIDI keyboard found. Plug one in and try again.';
    } catch {
      return 'MIDI access was not allowed.';
    }
  }, [pedal]);

  return {
    keys,
    tuning: tuningNow,
    stringCount,
    press,
    release,
    held,
    neckLit,
    octave,
    setOctave,
    velocity,
    setVelocity,
    sustain,
    topString,
    setTopString,
    padKey,
    setPadKey,
    pads,
    playPad,
    stopPad,
    keyCaps,
    neckCaps,
    midiOn,
    connectMidi,
    releaseAll: () => releaseAll.current(),
  };
}

export type InstrumentInput = ReturnType<typeof useInstrumentInput>;
