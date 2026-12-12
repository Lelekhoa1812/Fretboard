'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { describePlayed, type Heard } from '@/lib/playground/heard';
import { loadVoice } from '@/lib/audio/synth';
import { createPlayer, type Player } from '@/lib/playground/player';
import type { PNote, Score } from '@/lib/playground/score';
import { useWorkbench } from '../state';
import { InstrumentSurface } from './InstrumentSurface';
import { useInstrumentInput, type NoteEvent, type Surface } from './useInstrumentInput';

const TAKE_BPM = 60; // a take is timed in seconds: one beat a second
const STRUM_MS = 110; // a six-string strum spreads its notes over about 90 ms

/**
 * Play: the chosen instrument, large, ready at the first touch or key press. Notes or chords,
 * a sound, and Record to hear yourself back or keep the take for the editor.
 */
export function PlayMode({ instrument, tuning, onKeep }: { instrument: string; tuning: string; onKeep: (s: Score) => void }) {
  const { state } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(instrument as never)!;
  const [surface, setSurface] = useState<Surface>('notes');
  const [voice, setVoice] = useState(inst.voice);
  useEffect(() => {
    setVoice(inst.voice);
    void loadVoice(inst.voice);
  }, [inst.voice]);

  // ---- Recording a take: the clock starts with the first note played. ----
  const [rec, setRec] = useState<'off' | 'armed' | 'on'>('off');
  const take = useRef<{ t0: number | null; open: Map<number, { t: number; pos?: NoteEvent['pos'] }>; notes: PNote[] }>({ t0: null, open: new Map(), notes: [] });
  const [kept, setKept] = useState<Score | null>(null);
  const recRef = useRef(rec);
  recRef.current = rec;
  // What was just played, in words: the note and where, or the chord the held notes make.
  const sounding = useRef(new Map<number, NoteEvent['pos']>());
  // Notes struck within a strum's length of each other count as one chord, even if let go at once.
  const struck = useRef<{ midi: number; t: number }[]>([]);
  const [heard, setHeard] = useState<Heard | null>(null);
  const placeRef = useRef({ instrument, tuning, accidentals: state.accidentals });
  placeRef.current = { instrument, tuning, accidentals: state.accidentals };
  const onNote = useCallback((e: NoteEvent) => {
    if (e.on) {
      sounding.current.set(e.midi, e.pos);
      const now = performance.now();
      struck.current = [...struck.current.filter((x) => now - x.t < STRUM_MS), { midi: e.midi, t: now }];
      setHeard(describePlayed([...sounding.current.keys(), ...struck.current.map((x) => x.midi)], e, placeRef.current));
    } else sounding.current.delete(e.midi);
    if (recRef.current === 'off') return;
    const now = performance.now();
    const t = take.current;
    if (e.on) {
      if (t.t0 === null) {
        t.t0 = now;
        setRec('on');
      }
      t.open.set(e.midi, { t: now, pos: e.pos });
    } else {
      const o = t.open.get(e.midi);
      if (!o || t.t0 === null) return;
      t.open.delete(e.midi);
      t.notes.push({ midi: e.midi, start: ((o.t - t.t0) / 1000) * (TAKE_BPM / 60), dur: Math.max(0.05, (now - o.t) / 1000), track: 0, ...(o.pos ?? {}) });
    }
  }, []);
  const input = useInstrumentInput({ instrument, tuning, voice, surface, onNote });

  const player = useRef<Player | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => () => player.current?.dispose(), []);
  const startRec = () => {
    player.current?.pause();
    setPlaying(false);
    take.current = { t0: null, open: new Map(), notes: [] };
    setKept(null);
    setRec('armed');
  };
  const stopRec = () => {
    const t = take.current;
    const now = performance.now();
    if (t.t0 !== null) for (const [midi, o] of t.open) t.notes.push({ midi, start: (o.t - t.t0) / 1000, dur: Math.max(0.05, (now - o.t) / 1000), track: 0, ...(o.pos ?? {}) });
    setRec('off');
    if (!t.notes.length) return;
    setKept({
      title: `My ${inst.name.toLowerCase()} take`,
      bpm: TAKE_BPM,
      meter: [4, 4],
      tracks: [{ id: 0, name: inst.name, voice, instrument, tuning }],
      notes: t.notes.sort((a, b) => a.start - b.start),
    });
  };
  const playBack = () => {
    if (!kept) return;
    if (playing) {
      player.current?.pause();
      setPlaying(false);
      return;
    }
    if (!player.current) player.current = createPlayer(kept, { onEnd: () => setPlaying(false) });
    player.current.setScore(kept);
    player.current.play(0);
    setPlaying(true);
  };
  const seconds = kept ? Math.round(kept.notes.reduce((e, n) => Math.max(e, n.start + n.dur), 0)) : 0;

  return (
    <div className="pgplay">
      <InstrumentSurface
        input={input}
        instrument={instrument}
        tuning={tuning}
        surface={surface}
        onSurface={(s) => {
          input.releaseAll();
          setSurface(s);
        }}
        voice={voice}
        onVoice={setVoice}
        accidentals={state.accidentals}
      />
      <p className="pgplay__heard" aria-live="polite">
        {heard ? (
          <>
            <span className="pgplay__heardname">{heard.name}</span>
            <span className="pgplay__heardwhere">{heard.where}</span>
          </>
        ) : (
          <span className="pgplay__heardwhere">Play a note and its name shows here; hold two or more for the chord.</span>
        )}
      </p>
      <div className="pgplay__rec" role="group" aria-label="Record what you play">
        {rec === 'off' ? (
          <button className="btn btn--ghost btn--sm" onClick={startRec}>
            <span className="pgplay__dot" aria-hidden /> Record
          </button>
        ) : (
          <button className="btn btn--rec btn--sm" onClick={stopRec} aria-pressed>
            Stop
          </button>
        )}
        <span className="pgplay__status" aria-live="polite">
          {rec === 'armed' && 'Recording starts with the first note you play.'}
          {rec === 'on' && 'Recording…'}
          {rec === 'off' && kept && `Your take: ${kept.notes.length} notes, ${seconds || 1} s.`}
          {rec === 'off' && !kept && 'Record what you play to hear it back.'}
        </span>
        {rec === 'off' && kept && (
          <>
            <button className="btn btn--ghost btn--sm" onClick={playBack}>
              {playing ? 'Stop' : 'Play it back'}
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => onKeep(kept)}>
              Edit in Write and record
            </button>
            <button className="link" onClick={() => setKept(null)}>
              Discard
            </button>
          </>
        )}
      </div>
    </div>
  );
}
