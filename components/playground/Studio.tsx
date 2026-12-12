'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENTS, INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
import { loadVoice, playNote, voiceReady } from '@/lib/audio/synth';
import { createPlayer, type Player } from '@/lib/playground/player';
import { PIECES, pieceFor, pieceOn } from '@/lib/playground/pieces';
import { readMidi, writeMidi } from '@/lib/playground/midi';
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
  saveScores,
  scoreEnd,
  tabOf,
  trackColour,
  type PNote,
  type Score,
  type Track,
} from '@/lib/playground/score';
import { whiteCount } from '@/lib/theory/piano';
import { useWorkbench } from '../state';
import { useShell } from '../shell';
import { FallingNotes } from './FallingNotes';
import { InstrumentSurface, SoundSelect, useFinePointer } from './InstrumentSurface';
import { PianoRoll } from './PianoRoll';
import { useInstrumentInput, type NoteEvent, type Surface } from './useInstrumentInput';

type View = 'grid' | 'write' | 'stage';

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

/** The project left open last time, or a blank one on the app's instrument. */
function initialScore(instrument: string, tuning: string): Score {
  try {
    const raw = JSON.parse(localStorage.getItem(CURRENT_KEY) ?? 'null');
    // An empty draft holds nothing worth keeping, so it starts again on the app's instrument.
    if (isScore(raw) && raw.notes.length > 0) return raw;
  } catch {
    /* nothing saved */
  }
  return blankFor(instrument, tuning);
}

function blankFor(instrument: string, tuning: string): Score {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  if (!inst) return emptyScore();
  return emptyScore(inst.voice, inst.id, inst.tunings.some((t) => t.id === tuning) ? tuning : inst.tunings[0].id);
}

const fileName = (s: Score) => s.title.replace(/[^\w\- ]+/g, '').trim() || 'score';
function download(data: BlobPart, type: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/**
 * Write and record: several tracks, each with its instrument and sound; record from the
 * instrument below, draw notes on a grid, or write them as notes or tab; save, and take files
 * in and out as MIDI or the Playground's own format.
 */
export function Studio({ incoming, onTaken }: { incoming: { score: Score; n: number } | null; onTaken: () => void }) {
  const { state } = useWorkbench();
  const { toast } = useShell();
  const fine = useFinePointer();
  const [score, setScoreState] = useState<Score>(() => emptyScore());
  const [ready, setReady] = useState(false);
  const [trackId, setTrackId] = useState(0);
  const [view, setView] = useState<View>('grid');
  const [playing, setPlaying] = useState(false);
  const [recording, setRecording] = useState(false);
  const [metronome, setMetronome] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [noteLen, setNoteLen] = useState(1);
  const [snap, setSnap] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState<Score[]>([]);
  const [surface, setSurface] = useState<Surface>('notes');

  useEffect(() => {
    const s = initialScore(state.instrument, state.tuning);
    setScoreState(s);
    setTrackId(s.tracks[0].id);
    setSaved(loadScores());
    setReady(true);
  }, []);
  // A project with no notes yet follows the instrument chosen at the top of the page.
  useEffect(() => {
    if (!ready) return;
    if (score.notes.length > 0 || score.tracks.length !== 1 || score.tracks[0].instrument === state.instrument) return;
    const b = blankFor(state.instrument, state.tuning);
    setScoreState({ ...b, title: score.title });
    setTrackId(b.tracks[0].id);
    // Only a change of instrument should start this, not every edit to the score.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state.instrument, state.tuning]);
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

  const playheadRef = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  if (!player.current && typeof window !== 'undefined') player.current = createPlayer(score, { onEnd: () => setPlaying(false) });
  useEffect(() => () => player.current?.dispose(), []);
  useEffect(() => player.current?.setScore(score), [score]);
  useEffect(() => player.current?.setSpeed(speed), [speed]);
  useEffect(() => player.current?.setMetronome(metronome || recording), [metronome, recording]);
  const end = scoreEnd(score);
  const empty = score.notes.length === 0;
  useEffect(() => player.current?.setLoop(loop && end > 0 ? [0, end] : null), [loop, end]);
  const beat = useCallback(() => player.current?.beat() ?? 0, []);

  const setScore = useCallback((f: (s: Score) => Score) => setScoreState((s) => f(s)), []);
  const track = score.tracks.find((t) => t.id === trackId) ?? score.tracks[0];
  const trackInst = INSTRUMENT_BY_ID.get(track.instrument as never);
  const isKeys = !trackInst || trackInst.family === 'keyboard';
  const range = useMemo(() => rangeFor(score.notes), [score.notes]);
  const bar = barBeats(score.meter);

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
      return;
    }
    await loadVoices(score);
    let from = p.beat();
    if (from >= end - 1e-3) from = 0;
    p.play(from);
    setPlaying(true);
  };
  const rewind = () => {
    const p = player.current!;
    p.pause();
    p.play(0);
    p.pause();
    setPlaying(false);
  };

  // ---- Recording: a bar of clicks, then what is played lands on the chosen track. ----
  const rec = useRef<{ open: Map<number, { start: number; pos?: NoteEvent['pos'] }>; notes: PNote[]; track: number; from: number } | null>(null);
  const onNote = useCallback((e: NoteEvent) => {
    const r = rec.current;
    if (!r) return;
    const b = player.current!.beat();
    if (e.on) {
      if (b >= -0.25) r.open.set(e.midi, { start: Math.max(0, b), pos: e.pos });
      return;
    }
    const o = r.open.get(e.midi);
    if (!o) return;
    r.open.delete(e.midi);
    r.notes.push({ midi: e.midi, start: o.start, dur: Math.max(0.1, b - o.start), track: r.track, ...(o.pos ?? {}) });
  }, []);
  const input = useInstrumentInput({ instrument: track.instrument, tuning: track.tuning, voice: track.voice, surface, colour: trackColour(score.tracks.indexOf(track)), onNote });
  const record = async () => {
    const p = player.current!;
    if (recording) {
      const r = rec.current;
      if (r) for (const [midi, o] of r.open) r.notes.push({ midi, start: o.start, dur: Math.max(0.1, p.beat() - o.start), track: r.track, ...(o.pos ?? {}) });
      p.pause();
      p.setOpenEnded(false);
      setPlaying(false);
      setRecording(false);
      const taken = r?.notes ?? [];
      rec.current = null;
      if (taken.length) {
        const add = snap ? quantise(taken) : taken;
        setScore((s) => ({ ...s, notes: [...s.notes, ...add] }));
        // On a phone the transport is far above the instrument: the toast offers the playback there and then.
        const from = r?.from ?? 0;
        toast(`Recorded ${add.length} note${add.length === 1 ? '' : 's'} on ${track.name}`, {
          label: 'Play it back',
          run: () => {
            player.current?.play(from);
            setPlaying(true);
          },
        });
      } else toast('Nothing was recorded');
      return;
    }
    await loadVoices(score);
    const from = Math.max(0, Math.min(p.beat(), end));
    rec.current = { open: new Map(), notes: [], track: track.id, from };
    setRecording(true);
    // On a phone the instrument is far below the transport: bring it up to play on.
    if (!window.matchMedia('(min-width: 1024px)').matches) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => playheadRef.current?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' }));
    }
    // A bar of count-in: the clock starts a bar early and records from the beat it started at.
    p.setOpenEnded(true);
    p.play(from - bar);
    setPlaying(true);
  };

  // ---- Tracks and files ----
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
  const openScore = useCallback(
    (s: Score) => {
      player.current?.pause();
      setPlaying(false);
      setRecording(false);
      rec.current = null;
      const copy = structuredClone(s);
      setScoreState(copy);
      setTrackId(copy.tracks[0].id);
      player.current?.setScore(copy);
      player.current?.play(0);
      player.current?.pause();
      void loadVoices(copy);
    },
    [loadVoices],
  );
  const lastIncoming = useRef(0);
  useEffect(() => {
    if (incoming && incoming.n !== lastIncoming.current) {
      lastIncoming.current = incoming.n;
      openScore(incoming.score);
      onTaken();
    }
  }, [incoming, openScore, onTaken]);
  const save = () => {
    const list = [score, ...saved.filter((x) => x.title !== score.title)];
    setSaved(list);
    saveScores(list);
    toast(`Saved "${score.title}"`);
  };
  const fileInput = useRef<HTMLInputElement>(null);
  const importFile = async (f: File) => {
    if (f.size > 2_000_000) return toast('That file is larger than 2 MB.');
    if (/\.midi?$/i.test(f.name)) {
      const r = readMidi(new Uint8Array(await f.arrayBuffer()), f.name.replace(/\.midi?$/i, '').replace(/[_-]+/g, ' '));
      if ('error' in r) return toast(r.error);
      openScore(r.score);
      return toast(`Opened "${r.score.title}": ${r.score.tracks.length} track${r.score.tracks.length === 1 ? '' : 's'}.${r.notes.length ? ` ${r.notes.join(' ')}` : ''}`);
    }
    try {
      const data = JSON.parse(await f.text());
      if (!isScore(data)) throw new Error('not a score');
      openScore(data);
      toast(`Opened "${data.title}"`);
    } catch {
      toast('That file is neither a MIDI file nor a Playground score.');
    }
  };

  // ---- What lights up while the music plays ----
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

  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(800);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStageW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const keyW = Math.max(16, Math.min(40, Math.floor(stageW / whiteCount(range[0], range[1]))));
  const stage = view === 'stage' && isKeys;

  return (
    <div className="studio" ref={stageRef}>
      <div className="pg__head">
        <label className="pg__title">
          <span className="sr-only">Score title</span>
          <input className="pg__titleinput" value={score.title} maxLength={80} onChange={(e) => setScore((s) => ({ ...s, title: e.target.value }))} />
        </label>
        <div className="pg__files">
          <label className="field field--inline">
            <span className="sr-only">Open</span>
            <select
              className="select select--sm"
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'new') openScore(blankFor(state.instrument, state.tuning));
                else if (v.startsWith('p:')) {
                  // The starter piece as Learn a piece gives it: the part for the app's instrument, the rest for the app to play.
                  const on = pieceOn(PIECES.find((p) => p.id === v.slice(2))!, state.instrument);
                  openScore(pieceFor({ ...on.score, title: on.title }, state.instrument));
                }
                else if (v.startsWith('s:')) openScore(saved[Number(v.slice(2))]);
              }}
            >
              <option value="" disabled>
                Open…
              </option>
              <option value="new">New empty score</option>
              {saved.length > 0 && (
                <optgroup label="Saved on this device">
                  {saved.map((s, i) => (
                    <option key={i} value={`s:${i}`}>
                      {s.title}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Starter pieces">
                {PIECES.map((p) => (
                  <option key={p.id} value={`p:${p.id}`}>
                    {pieceOn(p, state.instrument).title}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <button className="btn btn--ghost btn--sm" onClick={save}>
            Save
          </button>
          <button className="btn btn--ghost btn--sm" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input ref={fileInput} type="file" accept=".mid,.midi,audio/midi,.json,application/json" hidden onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importFile(f);
          }} />
          <label className="field field--inline">
            <span className="sr-only">Download</span>
            <select
              className="select select--sm"
              value=""
              onChange={(e) => {
                if (e.target.value === 'mid') download(writeMidi(score) as BlobPart, 'audio/midi', `${fileName(score)}.mid`);
                if (e.target.value === 'json') download(JSON.stringify(score, null, 1), 'application/json', `${fileName(score)}.fretboard.json`);
              }}
            >
              <option value="" disabled>
                Download…
              </option>
              <option value="mid">MIDI file (.mid)</option>
              <option value="json">Playground file (.json)</option>
            </select>
          </label>
        </div>
      </div>

      {empty && !recording && (
        <p className="pg__start">
          Nothing here yet. Press <strong>Record on {track.name}</strong> and play the {(INSTRUMENT_BY_ID.get(track.instrument as never)?.name ?? 'instrument').toLowerCase()} at the bottom of the page, {fine ? 'click' : 'tap'} the grid to write notes, or choose a starter piece under Open.
        </p>
      )}

      <div className="pg__transport" role="group" aria-label="Playback">
        {/* With nothing written yet, Record is the one thing to press; Play waits until there is something to hear. */}
        <button className={`btn ${empty ? 'btn--ghost' : 'btn--primary'} pg__play`} onClick={play} disabled={recording || loading || empty}>
          {loading ? 'Loading sounds…' : playing && !recording ? 'Pause' : 'Play'}
        </button>
        <button className="btn btn--ghost" onClick={rewind} aria-label="Back to the start">
          ⏮
        </button>
        <button className={`btn ${recording ? 'btn--rec' : empty ? 'btn--primary' : 'btn--ghost'}`} onClick={record} aria-pressed={recording}>
          {recording ? 'Stop recording' : `Record on ${track.name}`}
        </button>
        <label className="field field--inline">
          <span className="field__label">Tempo</span>
          <input className="input input--num" type="number" min={30} max={240} value={score.bpm} onChange={(e) => setScore((s) => ({ ...s, bpm: Math.max(30, Math.min(240, Number(e.target.value) || 90)) }))} />
        </label>
        <label className="field--check pg__check">
          <input type="checkbox" checked={metronome} onChange={(e) => setMetronome(e.target.checked)} /> Click
        </label>
        {/* What a first take needs is above; the rest of the timing waits behind one line. */}
        <details className="pg__more">
          <summary>More timing</summary>
          <div className="pg__morebody">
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
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
            </label>
            <label className="field--check pg__check">
              <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap recordings to 1/16
            </label>
          </div>
        </details>
      </div>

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
            <SoundSelect label="" value={t.voice} onChange={(v) => updateTrack(t.id, { voice: v })} />
            <label className="field--check pg__check">
              <input type="checkbox" checked={!t.muted} onChange={(e) => updateTrack(t.id, { muted: !e.target.checked })} /> On
            </label>
            {(() => {
              const count = score.notes.filter((n) => n.track === t.id).length;
              return (
                <>
                  <span className="pg__count">
                    {count} {count === 1 ? 'note' : 'notes'}
                  </span>
                  {count > 0 && (
                    <button className="link" onClick={() => setScore((s) => ({ ...s, notes: s.notes.filter((n) => n.track !== t.id) }))}>
                      Clear
                    </button>
                  )}
                </>
              );
            })()}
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

      <div className="seg pg__views" role="tablist" aria-label="Edit as">
        {(
          [
            ['grid', 'Note grid'],
            ['write', trackInst && trackInst.family !== 'keyboard' ? 'Write tab or notes' : 'Write notes'],
            ...(isKeys ? ([['stage', 'Falling notes']] as const) : []),
          ] as const
        ).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={view === v} className="seg__item" onClick={() => setView(v)}>
            {l}
          </button>
        ))}
      </div>

      <div className="pg__body">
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
              <span className="pg__gridhint">
                {fine ? 'Click' : 'Tap'} the grid to add a note on {track.name}; {fine ? 'click' : 'tap'} a note to remove it.
              </span>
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

      {/* While recording on a phone the page brings this heading into view, so Stop is here beside the instrument too. */}
      <div className="pg__playhead" ref={playheadRef}>
        <h3 className="section-h">
          {track.name.toLowerCase() === trackInst?.name.toLowerCase() ? `Play the ${track.name.toLowerCase()}` : `Play ${track.name} on the ${trackInst?.name.toLowerCase() ?? 'piano'}`}
        </h3>
        {recording && (
          <button className="btn btn--rec btn--sm" onClick={record}>
            Stop recording
          </button>
        )}
      </div>
      <InstrumentSurface
        input={input}
        instrument={track.instrument}
        tuning={track.tuning}
        surface={surface}
        onSurface={(s) => {
          input.releaseAll();
          setSurface(s);
        }}
        voice={track.voice}
        accidentals={state.accidentals}
        lit={playLit}
        keyRange={stage ? range : undefined}
        keyWidth={stage ? keyW : undefined}
        compact={stage}
        stage={stage ? <div className="pg__stage"><FallingNotes score={score} beat={beat} lo={range[0]} hi={range[1]} keyWidth={keyW} height={260} held={() => input.held.keys()} /></div> : undefined}
      />
    </div>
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
