'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { click, loadVoice, now, outputDelay, playBuffer, stopAll, voiceReady } from '@/lib/audio/synth';
import { markActive } from '@/lib/progress/store';
import { credit, loadResults, newPass, result, saveResult, tellable, timingText, WINDOW, type Pass, type Result } from '@/lib/playground/playalong';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { fingerFor } from '@/lib/music/parts';
import { createPlayer, type Player } from '@/lib/playground/player';
import { PIECES, pieceOn } from '@/lib/playground/pieces';
import { arrangeFor } from '@/lib/playground/arrange';
import { readMidi } from '@/lib/playground/midi';
import { MUSICXML_BYTES, readMusicXmlFile } from '@/lib/playground/musicxml';
import { barBeats, isScore, rangeFor, scoreEnd, trackColour, type PNote, type Score } from '@/lib/playground/score';
import type { LibraryPiece } from '@/lib/playground/library';
import { loadLibraryScores } from '@/lib/playground/library-client';
import { whiteCount } from '@/lib/theory/piano';
import { useWorkbench } from '../state';
import { useShell } from '../shell';
import { useKeepAwake } from '@/lib/device';
import { FallingNotes } from './FallingNotes';
import { InstrumentSurface } from './InstrumentSurface';
import { StringHighway } from './StringHighway';
import { useInstrumentInput, type NoteEvent } from './useInstrumentInput';
import { useMicNotes } from './useMicNotes';
import { canRecord, useTake } from './useTake';
import { AudioLoop } from './AudioLoop';
import { bestOctave, bestTop } from '@/lib/playground/typing';

type Comparing = 'take' | 'both' | 'piece';
type Mode = 'watch' | 'along' | 'wait';
const MINE_KEY = 'fretboard.playground.mine';
const MAX_MINE = 12;
/** Mutopia's instrument names, for "only pieces for my instrument". */
const LIB_INSTRUMENT: Record<string, string> = { piano: 'Piano', guitar: 'Guitar', ukulele: 'Guitar', violin: 'Violin', viola: 'Viola', cello: 'Cello', bass4: 'Double', bass5: 'Double' };

interface Mine {
  score: Score;
  added: number;
}

function loadMine(): Mine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(MINE_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((m) => m && isScore(m.score)) : [];
  } catch {
    return [];
  }
}
/** Keeps the list on this device, dropping the oldest pieces when storage is full. */
function saveMine(list: Mine[]): boolean {
  let l = list.slice(0, MAX_MINE);
  while (l.length) {
    try {
      localStorage.setItem(MINE_KEY, JSON.stringify(l));
      return true;
    } catch {
      l = l.slice(0, -1);
    }
  }
  return false;
}
const mineNotesFor = (s: Score, tracks: Set<number>) => s.notes.filter((n) => tracks.has(n.track));

export interface Open {
  original: Score;
  /** Other movements of the same piece, to switch between. */
  movements?: Array<{ name: string; score: Score }>;
}

/**
 * Learn a piece: pick one (starter pieces, the public-domain library, your own MIDI files, or what
 * the coach sent), then practise it: watch it, play along in time, or have it wait for each note.
 */
/** What a wrong note in Wait for me was, and which way the wanted note lies. */
function missHint(heard: number, want: number[], name: (m: number) => string): string {
  const near = want.reduce((a, b) => (Math.abs(b - heard) < Math.abs(a - heard) ? b : a));
  if ((heard - near) % 12 === 0) return `That was ${name(heard)}: the right note, in another octave.`;
  return `That was ${name(heard)}, ${heard > near ? 'too high' : 'too low'}.`;
}

export function LearnMode({ instrument, open, setOpen }: { instrument: string; open: Open | null; setOpen: (o: Open | null) => void }) {
  const { toast } = useShell();
  const [mine, setMine] = useState<Mine[]>([]);
  useEffect(() => setMine(loadMine()), []);
  const remember = useCallback(
    (s: Score) => {
      const next = [{ score: s, added: Date.now() }, ...mine.filter((m) => m.score.title !== s.title)];
      setMine(next.slice(0, MAX_MINE));
      if (!saveMine(next)) toast('Storage on this device is full, so this piece is open but not kept.');
    },
    [mine, toast],
  );

  // Keyboard and screen-reader users keep their place: opening a piece lands on its title, and going
  // back lands on the piece just left. The first render is skipped, so a resumed piece takes no focus.
  const lastTitle = useRef<string | null>(open?.original.title ?? null);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const left = lastTitle.current;
    lastTitle.current = open?.original.title ?? null;
    requestAnimationFrame(() => {
      if (open) document.querySelector<HTMLElement>('.study__title h3')?.focus();
      else
        ([...document.querySelectorAll<HTMLElement>('.learn__piece')].find((b) => left && b.querySelector('.learn__name')?.textContent?.trim() === left) ??
          document.querySelector<HTMLElement>('.learn__piece'))?.focus();
    });
  }, [open]);

  if (open) return <Practice key={`${open.original.title}-${instrument}`} open={open} instrument={instrument} onBack={() => setOpen(null)} onMovement={(s) => setOpen({ ...open, original: s })} />;
  return (
    <Shelf
      instrument={instrument}
      mine={mine}
      onOpen={setOpen}
      onRemember={remember}
      onForget={(t) => {
        const next = mine.filter((m) => m.score.title !== t);
        setMine(next);
        saveMine(next);
      }}
    />
  );
}

function Shelf({ instrument, mine, onOpen, onRemember, onForget }: { instrument: string; mine: Mine[]; onOpen: (o: Open) => void; onRemember: (s: Score) => void; onForget: (title: string) => void }) {
  const { toast } = useShell();
  const inst = INSTRUMENT_BY_ID.get(instrument as never)!;
  const file = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const addFile = async (f: File) => {
    const sheet = /\.(musicxml|mxl|xml)$/i.test(f.name);
    if (f.size > (sheet ? MUSICXML_BYTES : 2_000_000)) return toast(`That file is larger than ${sheet ? 8 : 2} MB.`);
    const name = f.name.replace(/\.(mid|midi|json|musicxml|mxl|xml)$/i, '').replace(/[_-]+/g, ' ').trim() || 'My piece';
    if (/\.json$/i.test(f.name)) {
      try {
        const data = JSON.parse(await f.text());
        if (!isScore(data)) throw new Error('no');
        onRemember(data);
        onOpen({ original: data });
      } catch {
        toast('That file is not a Playground score.');
      }
      return;
    }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const r = sheet ? await readMusicXmlFile(bytes, name) : readMidi(bytes, name);
    if ('error' in r) return toast(r.error);
    onRemember(r.score);
    onOpen({ original: r.score });
    if (r.notes.length) toast(r.notes.join(' '));
  };

  // ---- The public-domain library ----
  const [q, setQ] = useState('');
  const [onlyMine, setOnlyMine] = useState(true);
  const [found, setFound] = useState<{ pieces: LibraryPiece[]; more: boolean; start: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const search = async (start = 0) => {
    const instrumentName = onlyMine ? LIB_INSTRUMENT[instrument] ?? '' : '';
    if (!q.trim() && !instrumentName) return toast('Type a composer or a piece to search for.');
    setBusy('search');
    try {
      const res = await fetch(`/api/library?${new URLSearchParams({ q: q.trim(), instrument: instrumentName, start: String(start) })}`, { signal: AbortSignal.timeout(20_000) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'The library did not answer.');
      setFound((f) => ({ pieces: start && f ? [...f.pieces, ...data.pieces] : data.pieces, more: data.more, start }));
    } catch (e) {
      const slow = (e as Error).name === 'TimeoutError' || e instanceof TypeError;
      toast(slow || !(e as Error).message ? 'The library could not be reached. Try again in a moment.' : (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const load = async (p: LibraryPiece) => {
    setBusy(`p${p.id}`);
    try {
      const got = await loadLibraryScores(p.id, p.instrument);
      onRemember(got.original);
      onOpen(got);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={`learn${drag ? ' learn--drag' : ''}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setDrag(true);
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const f = e.dataTransfer.files?.[0];
        if (f) void addFile(f);
      }}
    >
      <section className="learn__sec" aria-labelledby="learn-start">
        <h3 id="learn-start" className="learn__h">Start here</h3>
        <ul className="learn__list">
          {PIECES.map((p) => pieceOn(p, instrument)).map(({ title, score }, i) => (
            <li key={PIECES[i].id}>
              <button className="learn__piece" onClick={() => onOpen({ original: score })}>
                <span className="learn__name">{title}</span>
                <span className="learn__by">
                  {PIECES[i].by} · {PIECES[i].level}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="learn__sec" aria-labelledby="learn-mine">
        <h3 id="learn-mine" className="learn__h">Your pieces</h3>
        <ul className="learn__list">
          {mine.map((m) => (
            <li key={m.score.title} className="learn__mine">
              <button className="learn__piece" onClick={() => onOpen({ original: m.score })}>
                <span className="learn__name">{m.score.title}</span>
                <span className="learn__by">{m.score.info?.composer ?? `${m.score.tracks.length} part${m.score.tracks.length === 1 ? '' : 's'}`}</span>
              </button>
              <button className="link learn__forget" aria-label={`Remove ${m.score.title}`} onClick={() => onForget(m.score.title)}>
                Remove
              </button>
            </li>
          ))}
          <li>
            <button className="learn__piece learn__piece--add" onClick={() => file.current?.click()}>
              <span className="learn__name">Add a MIDI or MusicXML file</span>
              <span className="learn__by">Or drop a .mid, .musicxml or .mxl file here</span>
            </button>
            <input ref={file} type="file" accept=".mid,.midi,audio/midi,audio/x-midi,.musicxml,.mxl,.xml,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void addFile(f);
            }} />
          </li>
        </ul>
      </section>

      <AudioLoop />

      <section className="learn__sec" aria-labelledby="learn-lib">
        <h3 id="learn-lib" className="learn__h">Public-domain library</h3>
        <p className="learn__note">More than 2,000 pieces from the Mutopia Project, typeset by volunteers from editions out of copyright, free to play and share.</p>
        <form
          className="learn__search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void search(0);
          }}
        >
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Composer or title: Bach, Mozart, sonata, Für Elise" aria-label="Search the public-domain library" maxLength={60} />
          {LIB_INSTRUMENT[instrument] && (
            <label className="field--check pg__check">
              <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Only for {inst.name.toLowerCase()}
            </label>
          )}
          <button className="btn btn--primary btn--sm" disabled={busy === 'search'}>
            {busy === 'search' ? 'Searching…' : 'Search'}
          </button>
        </form>
        {found && (
          <>
            {found.pieces.length === 0 && <p className="learn__note">Nothing found. Try a composer&apos;s name, or untick “Only for {inst.name.toLowerCase()}”.</p>}
            <ul className="learn__results">
              {found.pieces.map((p) => (
                <li key={p.id} className="learn__result">
                  <div>
                    <span className="learn__name">{p.title}</span>
                    <span className="learn__by">
                      {p.composer} · {p.instrument}
                      {p.movements ? ' · several movements' : ''}
                    </span>
                    <span className="learn__licence">{p.licence}</span>
                  </div>
                  <button className="btn btn--secondary btn--sm" disabled={busy !== null} onClick={() => void load(p)} aria-label={`Learn ${p.title}`}>
                    {busy === `p${p.id}` ? 'Loading…' : 'Learn it'}
                  </button>
                </li>
              ))}
            </ul>
            {found.more && (
              <button className="btn btn--ghost btn--sm" disabled={busy !== null} onClick={() => void search(found.start + 10)}>
                More results
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Practice({ open, instrument, onBack, onMovement }: { open: Open; instrument: string; onBack: () => void; onMovement: (s: Score) => void }) {
  const { state } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(instrument as never)!;
  const keys = inst.family === 'keyboard';
  const arranged = useMemo(() => arrangeFor(open.original, instrument), [open.original, instrument]);
  const score = arranged.score;
  const [mode, setMode] = useState<Mode>('watch');
  const [practise, setPractise] = useState<Set<number>>(() => new Set(arranged.learner));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  /** The bars a loop goes round, counted from 0, first and last included. */
  const [bars, setBars] = useState<[number, number] | null>(null);
  /** Loop slowly, then a step faster every other pass, up to full speed. */
  const [ramp, setRamp] = useState(false);
  const [names, setNames] = useState(false);
  const [tally, setTally] = useState<{ hit: number; miss: number; total: number; last?: number } | null>(null);
  const [waiting, setWaiting] = useState<number[] | null>(null);
  const [loading, setLoading] = useState(false);
  const end = scoreEnd(score);
  const learnerTrack = score.tracks.find((t) => practise.has(t.id)) ?? score.tracks[0];
  const barLength = barBeats(score.meter);
  const barCount = Math.max(1, Math.ceil(end / barLength - 1e-6));
  const [firstBar, lastBar] = bars && bars[1] < barCount ? bars : [0, barCount - 1];
  // Where this practice starts and stops: the looped bars, or the whole piece.
  const lo = loop ? firstBar * barLength : 0;
  const hi = loop ? Math.min(end, (lastBar + 1) * barLength) : end;
  useEffect(() => setBars(null), [score]);

  const player = useRef<Player | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const ended = useRef<() => void>(() => {});
  if (!player.current && typeof window !== 'undefined') player.current = createPlayer(score, { onEnd: () => ended.current() });
  useEffect(() => () => player.current?.dispose(), []);
  useEffect(() => player.current?.setScore(score), [score]);
  useEffect(() => player.current?.setSpeed(speed), [speed]);
  useEffect(() => player.current?.setSilent(mode === 'watch' ? new Set() : practise), [mode, practise]);
  useEffect(() => player.current?.setLoop(loop && hi > lo ? [lo, hi] : null), [loop, lo, hi]);
  const beat = useCallback(() => player.current?.beat() ?? 0, []);

  // ---- Wait for me: the music stops at each of the learner's notes until they play it. ----
  const groups = useMemo(() => {
    const by = new Map<number, Set<number>>();
    for (const n of score.notes) if (practise.has(n.track)) {
      const k = Math.round(n.start * 32) / 32;
      by.set(k, (by.get(k) ?? new Set()).add(n.midi));
    }
    return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([start, midis]) => ({ start, midis }));
  }, [score.notes, practise]);
  const wait = useRef({ idx: 0, got: new Set<number>() });
  /** The first moment the learner has a note at or after this beat. */
  const groupFrom = useCallback((beat: number) => {
    const i = groups.findIndex((g) => g.start >= beat - 1e-3);
    return i < 0 ? groups.length : i;
  }, [groups]);
  // The last wrong note in Wait for me, so the learner hears what they played and which way to go.
  const [heard, setHeard] = useState<number | null>(null);
  // ---- Play along: what was heard, when, and what that says. ----
  const pass = useRef<Pass>(newPass());
  /** Notes of the next time round, played a moment before the loop turns. */
  const early = useRef<Pass>(newPass());
  /** The time round before, still open for a note that is only now being read. */
  const before = useRef<{ pass: Pass; notes: PNote[] } | null>(null);
  const judged = useRef<PNote[]>([]);
  const counting = useRef<{ startAt: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [countingIn, setCountingIn] = useState(false);
  // ---- Record and compare: one take, kept while the piece is open. ----
  const takes = useTake();
  const [record, setRecord] = useState(false);
  const [shown, setComparing] = useState<Comparing | null>(null);
  const comparing = useRef<{ source: { stop: () => void } | null; tail?: ReturnType<typeof setTimeout> } | null>(null);
  const closing = useRef<{ at: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [report, setReport] = useState<(Result & { best: number | null }) | null>(null);
  const pieceKey = `${score.title}|${instrument}|${[...practise].sort().join()}`;
  const secondsPerBeat = 60 / (score.bpm * speed);
  const finishPass = useRef<(p: Pass, notes: PNote[]) => void>(() => {});
  finishPass.current = (done, notes) => {
    // Nothing heard at all is someone listening, not a score of nought.
    if (!done.hits.size) return;
    const r = result(done, notes, barLength);
    const whole = !loop || (firstBar === 0 && lastBar === barCount - 1);
    setReport({ ...r, best: whole ? saveResult(localStorage, pieceKey, r).best : null });
    setTally((t) => (t ? (t.last === undefined ? { ...t, hit: r.hit } : { ...t, last: r.hit }) : t));
  };
  const cancelCount = () => {
    if (counting.current) {
      clearTimeout(counting.current.timer);
      counting.current = null;
      stopAll();
    }
    setCountingIn(false);
  };
  const cancelClosing = () => {
    if (closing.current) clearTimeout(closing.current.timer);
    closing.current = null;
  };
  useEffect(
    () => () => {
      cancelCount();
      cancelClosing();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  ended.current = () => {
    setPlaying(false);
    const c = comparing.current;
    if (c) {
      // The last note rings on for a moment in the recording too.
      c.tail = setTimeout(stopCompare, 1200);
      return;
    }
    if (mode !== 'along') return;
    // A moment more, so the last note is not cut off.
    if (takes.recording) setTimeout(takes.finish, 800);
    cancelClosing();
    const done = pass.current;
    const notes = judged.current;
    closing.current = {
      at: now(),
      timer: setTimeout(() => {
        closing.current = null;
        finishPass.current(done, notes);
      }, 800),
    };
  };
  const waitingRef = useRef<number[] | null>(null);
  waitingRef.current = waiting;
  useEffect(() => {
    if (!playing || mode !== 'wait') return;
    let raf = 0;
    const tick = () => {
      const p = player.current!;
      const g = groups[wait.current.idx];
      if (g && p.playing() && p.beat() >= g.start - 1e-3) {
        p.pause();
        setWaiting([...g.midis]);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, mode, groups]);

  // A loop starts a fresh pass: what was waited for, hit and counted last time round is owed again.
  const passes = useRef(0);
  useEffect(() => {
    if (!playing || !loop) return;
    let raf = 0;
    let last = player.current!.beat();
    const tick = () => {
      const beat = player.current!.beat();
      // Only the jump back to the start is this far behind the frame before.
      if (beat < last - 0.5) {
        passes.current++;
        wait.current = { idx: groupFrom(lo), got: new Set() };
        const done = pass.current;
        const notes = judged.current;
        before.current = { pass: done, notes };
        pass.current = early.current;
        early.current = newPass();
        setTally((t) => (t ? { ...t, hit: pass.current.hits.size, miss: 0, last: done.hits.size } : t));
        setTimeout(() => finishPass.current(done, notes), 800);
        if (ramp && passes.current % 2 === 0) setSpeed((x) => Math.min(1, Math.round((x + 0.1) * 100) / 100));
      }
      last = beat;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loop, ramp, lo, groupFrom]);

  const live = useRef({ mode, playing, groups, speed, score, lo, hi, loop });
  live.current = { mode, playing, groups, speed, score, lo, hi, loop };
  /** Where the music is, counting down to the first beat and on past the last. */
  const beatNow = () => {
    const { score: s, speed: sp, lo: from, hi: to } = live.current;
    const bps = (s.bpm * sp) / 60;
    if (counting.current) return from - Math.max(0, counting.current.startAt - now()) * bps;
    if (closing.current) return to + (now() - closing.current.at) * bps;
    return player.current!.beat();
  };
  /** `ago` is how long since the note was struck: nought from the screen or a MIDI key, more from the microphone. */
  const onNote = useCallback((e: NoteEvent, ago = 0) => {
    if (!e.on) return;
    const { mode: m, playing: pl, groups: gs, speed: sp, score: s, lo: from, hi: to, loop: looping } = live.current;
    const p = player.current!;
    const b = p.beat();
    if (m === 'wait' && pl) {
      const w = wait.current;
      const g = gs[w.idx];
      // A note may come a little early, as long as it is one of those wanted next.
      if (g && g.midis.has(e.midi) && b >= g.start - 0.75) {
        w.got.add(e.midi);
        setHeard(null);
        setTally((t) => (t ? { ...t, hit: t.hit + 1 } : t));
        if ([...g.midis].every((x) => w.got.has(x))) {
          w.idx++;
          w.got = new Set();
          setWaiting(null);
          if (!p.playing()) p.play(g.start);
        }
      } else {
        if (g && b >= g.start - 0.75) setHeard(e.midi);
        setTally((t) => (t ? { ...t, miss: t.miss + 1 } : t));
      }
    } else if (m === 'along' && !comparing.current && (pl || closing.current)) {
      const spb = 60 / (s.bpm * sp);
      const at = beatNow() - (ago + outputDelay()) / spb;
      const window = ago ? WINDOW.mic : WINDOW.keys;
      const round = to - from;
      // A note on the turn of a loop may belong to the pass just ended, or to the one about to start.
      if (looping && before.current && at < from && credit(before.current.pass, before.current.notes, e.midi, at + round, spb, window, ago > 0)) return;
      let ok = credit(pass.current, judged.current, e.midi, at, spb, window, ago > 0);
      if (!ok && looping) ok = credit(early.current, judged.current, e.midi, at - round, spb, window, ago > 0);
      if (ok) markActive();
      // A microphone also hears the room and the speakers, so what it cannot place is not a mistake.
      setTally((t) => (t ? (ok ? { ...t, hit: pass.current.hits.size } : ago ? t : { ...t, miss: t.miss + 1 }) : t));
    }
  }, []);
  const input = useInstrumentInput({ instrument, tuning: learnerTrack.tuning, voice: learnerTrack.voice, surface: 'notes', colour: '#a0beff', onNote });
  // On a real instrument, the microphone hears the player. In Wait for me only the note waited for counts,
  // and once the music has stopped to wait, anything else heard is said. In Play along each note is timed.
  const wanted = () => {
    const { mode: m, playing: pl, groups: gs, speed: sp, score: s } = live.current;
    if (!pl || comparing.current) return undefined;
    if (m === 'wait') return gs[wait.current.idx];
    if (m !== 'along') return undefined;
    const spb = 60 / (s.bpm * sp);
    const at = beatNow();
    return gs.find((g) => g.start > at - 0.9 / spb && g.start < at + 0.2 / spb && judged.current.some((n) => !pass.current.hits.has(n) && Math.abs(n.start - g.start) < 0.05));
  };
  const allHeard = (ago: number) => {
    for (const midi of wanted()?.midis ?? []) onNote({ midi, on: true }, ago);
  };
  const micHeard = useCallback((midi: number, ago: number) => {
    if (live.current.mode === 'along') return onNote({ midi, on: true }, ago);
    const g = wanted();
    if (!g) return;
    // The same note in two octaves is one note to a microphone.
    if (new Set([...g.midis].map(mod12)).size === 1 && g.midis.size > 1 && g.midis.has(midi)) allHeard(ago);
    else if (g.midis.has(midi)) onNote({ midi, on: true }, ago);
    else if (waitingRef.current) setHeard(midi);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const mic = useMicNotes(micHeard, { wanted: () => (waitingRef.current || live.current.mode === 'along' ? [...(wanted()?.midis ?? [])] : null), heard: allHeard });
  useKeepAwake(playing);
  useEffect(() => {
    if (mode === 'watch') mic.stop();
  }, [mode, mic.stop]);

  const stopCompare = () => {
    const c = comparing.current;
    if (!c) return;
    comparing.current = null;
    clearTimeout(c.tail);
    c.source?.stop();
    setComparing(null);
    setPlaying(false);
    // Back to the top, so the next Play starts a fresh, scored run.
    player.current!.play(lo);
    player.current!.pause();
    // What the app leaves to the learner goes quiet again.
    player.current!.setSilent(live.current.mode === 'watch' ? new Set() : practise);
  };
  useEffect(() => () => stopCompare(), []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Plays the take, the piece, or both from the same first beat. */
  const compare = async (what: Comparing) => {
    const p = player.current!;
    stopCompare();
    cancelCount();
    cancelClosing();
    takes.abort();
    p.pause();
    setWaiting(null);
    const ids = [...new Set(score.tracks.map((t) => t.voice))];
    if (!ids.every(voiceReady)) {
      setLoading(true);
      await Promise.all(ids.map(loadVoice));
      setLoading(false);
    }
    p.setSilent(what === 'take' ? new Set(score.tracks.map((t) => t.id)) : new Set());
    const source = what !== 'piece' && takes.take ? playBuffer(takes.take.buffer, now() + 0.05, takes.take.offset, takes.take.gain) : null;
    comparing.current = { source };
    setComparing(what);
    setPlaying(true);
    p.play(lo);
  };
  const play = async () => {
    const p = player.current!;
    if (comparing.current) return stopCompare();
    if (playing) {
      takes.finish();
      cancelCount();
      p.pause();
      setPlaying(false);
      setWaiting(null);
      return;
    }
    const ids = [...new Set(score.tracks.map((t) => t.voice))];
    if (!ids.every(voiceReady)) {
      setLoading(true);
      await Promise.all(ids.map(loadVoice));
      setLoading(false);
    }
    let from = p.beat();
    if (from >= hi - 1e-3 || from < lo) from = lo;
    const practising = mode !== 'watch';
    cancelClosing();
    if (from <= lo + 1e-3) {
      from = lo;
      passes.current = 0;
      wait.current = { idx: groupFrom(lo), got: new Set() };
      pass.current = newPass();
      early.current = newPass();
      before.current = null;
      setReport(null);
      let mine = score.notes.filter((n) => practise.has(n.track) && n.start >= lo - 1e-3 && n.start < hi - 1e-3);
      if (mode === 'along' && mic.state === 'on') mine = tellable(mine, score.notes.filter((n) => !practise.has(n.track) && !score.tracks.find((t) => t.id === n.track)?.muted));
      judged.current = mine;
      setTally(practising ? { hit: 0, miss: 0, total: mine.length } : null);
    } else if (mode === 'wait') {
      wait.current = { idx: groupFrom(from), got: new Set() };
    }
    setWaiting(null);
    // Only a run from the top can be lined up with the piece, so only that is recorded.
    if (mode === 'along' && record && !loop && from <= lo + 1e-3) {
      setLoading(true);
      await takes.begin();
      setLoading(false);
      if (!player.current || live.current.mode !== 'along') return takes.abort();
    }
    setPlaying(true);
    if (mode !== 'along' || from > lo + 1e-3) return p.play(from);
    // A bar of clicks first, so the first note can be played in time.
    const beats = score.meter[0];
    const each = (barLength / beats) * secondsPerBeat;
    const first = now() + 0.1;
    for (let i = 0; i < beats; i++) click(first + i * each, i === 0);
    const startAt = first + beats * each;
    takes.musicStarts(startAt);
    setCountingIn(true);
    counting.current = {
      startAt,
      timer: setTimeout(() => {
        counting.current = null;
        setCountingIn(false);
        p.play(lo);
      }, (startAt - now() - 0.05) * 1000),
    };
  };
  const restart = () => {
    const p = player.current!;
    stopCompare();
    takes.abort();
    cancelCount();
    cancelClosing();
    setReport(null);
    p.pause();
    p.play(lo);
    p.pause();
    setPlaying(false);
    setWaiting(null);
    setTally(null);
    setHeard(null);
    wait.current = { idx: groupFrom(lo), got: new Set() };
  };
  useEffect(() => {
    restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, practise, lo, hi]);
  useEffect(() => takes.discard(), [score, practise, lo, hi, speed, takes.discard]);
  // Moves past a note that will not come: a microphone that cannot hear it, or a stretch too far.
  const skip = () => {
    const g = groups[wait.current.idx];
    if (!g) return;
    const owed = g.midis.size - wait.current.got.size;
    wait.current = { idx: wait.current.idx + 1, got: new Set() };
    setTally((t) => (t ? { ...t, miss: t.miss + owed } : t));
    setWaiting(null);
    setHeard(null);
    player.current!.play(g.start);
  };

  // Keys and strings lit by the music: what sounds now, in its part's colour.
  const [playLit, setPlayLit] = useState<{ keys: Map<number, string>; neck: Map<string, string> }>({ keys: new Map(), neck: new Map() });
  useEffect(() => {
    if (!playing) return setPlayLit({ keys: new Map(), neck: new Map() });
    let raf = 0;
    let last = '';
    const tick = () => {
      const b = beat();
      const k = new Map<number, string>();
      const nk = new Map<string, string>();
      for (const n of score.notes) {
        if (!(n.start <= b && b < n.start + n.dur - 0.03)) continue;
        const c = trackColour(score.tracks.findIndex((t) => t.id === n.track));
        if (keys || practise.has(n.track)) k.set(n.midi, c);
        if (practise.has(n.track) && n.string !== undefined) nk.set(`${n.string}:${n.fret}`, c);
      }
      const sig = [...k.keys(), ...nk.keys()].join(',');
      if (sig !== last) {
        last = sig;
        setPlayLit({ keys: k, neck: nk });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, score, beat, keys, practise]);
  const lit = useMemo(() => {
    const m = new Map<number, string | true>(playLit.keys);
    if (waiting) for (const k of waiting) m.set(k, '#7cf3c8');
    return m;
  }, [playLit, waiting]);
  const neckLit = useMemo(() => {
    const m = new Map(playLit.neck);
    if (waiting) for (const n of score.notes) if (practise.has(n.track) && waiting.includes(n.midi) && n.string !== undefined && Math.abs(n.start - (groups[wait.current.idx]?.start ?? -1)) < 0.05) m.set(`${n.string}:${n.fret}`, '#7cf3c8');
    return m;
  }, [playLit, waiting, score.notes, practise, groups]);

  // Typing reaches the piece: the octave of the keys, or the strings under the rows of keys.
  const { setOctave, setTopString, stringCount } = input;
  useEffect(() => {
    if (keys) setOctave(bestOctave(mineNotesFor(score, practise).map((n) => n.midi)));
    else setTopString(bestTop(mineNotesFor(score, practise).filter((n) => n.string !== undefined) as Array<{ string: number; fret: number }>, stringCount));
  }, [score, practise, keys, stringCount, setOctave, setTopString]);

  // The stage: falling notes onto the keyboard, or a highway of strings onto the fingerboard.
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(800);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStageW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const range = useMemo(() => rangeFor(score.notes), [score.notes]);
  const keyW = Math.max(16, Math.min(40, Math.floor(stageW / whiteCount(range[0], range[1]))));
  const mineNotes = useMemo(() => score.notes.filter((n) => practise.has(n.track)), [score.notes, practise]);
  const bowed = inst.family === 'bowed';
  const name = (m: number) => noteLabel(noteFromPc(mod12(m), state.accidentals));
  const maxFret = Math.max(7, ...mineNotes.map((n) => n.fret ?? 0));

  const hands = keys && score.tracks.length === 2 && /right/i.test(score.tracks[0].name) && /left/i.test(score.tracks[1].name);
  // A duet (or more): one part each, and the app plays the others.
  const parts = arranged.parts && arranged.parts.length > 1 ? arranged.parts : null;
  const others = score.tracks.filter((t) => !practise.has(t.id) && score.notes.some((n) => n.track === t.id));
  const othersOn = others.length && others.every((t) => t.instrument === instrument) ? ` on the ${inst.name.toLowerCase()}` : others.every((t) => t.voice === 'piano') ? ' on piano' : '';
  const byline = open.original.info?.credit;
  const bestSoFar = useMemo(() => (typeof window === 'undefined' ? undefined : loadResults(localStorage)[pieceKey]?.best), [pieceKey, report]);

  return (
    <div className="study" ref={stageRef}>
      <div className="study__head">
        <button className="btn btn--ghost btn--sm" onClick={onBack}>
          ← Pieces
        </button>
        <div className="study__title">
          <h3 tabIndex={-1}>{score.title}</h3>
          <p>
            {open.original.info?.composer ?? (keys ? '' : `Arranged for ${inst.name.toLowerCase()}`)}
            {byline && (
              <>
                {open.original.info?.composer ? ' · ' : ''}
                {open.original.info?.url ? (
                  <a href={open.original.info.url} target="_blank" rel="noreferrer">
                    {byline}
                  </a>
                ) : (
                  byline
                )}
              </>
            )}
          </p>
        </div>
        {open.movements && (
          <label className="field field--inline">
            <span className="field__label">Movement</span>
            <select className="select select--sm" value={open.movements.findIndex((m) => m.score === open.original)} onChange={(e) => onMovement(open.movements![Number(e.target.value)].score)}>
              {open.movements.map((m, i) => (
                <option key={i} value={i}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="study__bar" role="group" aria-label="Practice">
        <button
          className="btn btn--primary study__play"
          onClick={() => {
            // On a phone, starting brings the music and the neck into view together, under the status line.
            if (!playing && !waiting && !window.matchMedia('(min-width: 1024px)').matches) statusRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
            play();
          }}
          disabled={loading}
        >
          {loading ? 'Loading sounds…' : playing || waiting ? 'Pause' : 'Play'}
        </button>
        <button className="btn btn--ghost" onClick={restart} aria-label="Back to the start">
          ⏮
        </button>
        <div className="seg seg--quiet" role="radiogroup" aria-label="How to practise">
          {(
            [
              ['watch', 'Watch'],
              ['along', 'Play along'],
              ['wait', 'Wait for me'],
            ] as const
          ).map(([m, l]) => (
            <button key={m} role="radio" aria-checked={mode === m} className="seg__item" onClick={() => setMode(m)}>
              {l}
            </button>
          ))}
        </div>
        {mode !== 'watch' && (
          <button className="btn btn--ghost" aria-pressed={mic.state === 'on'} disabled={mic.state === 'asking' || mic.state === 'unsupported'} onClick={() => (mic.state === 'on' ? mic.stop() : void mic.start())}>
            {mic.state === 'on' ? 'Stop listening' : mic.state === 'asking' ? 'Asking for the microphone…' : 'Hear my instrument'}
          </button>
        )}
        {mode !== 'watch' && mic.state === 'on' && (
          <span className="mic-level" aria-hidden title="How loud the microphone hears you">
            <span style={{ transform: `scaleX(${mic.level})` }} />
          </span>
        )}
        {waiting && (
          <button className="btn btn--ghost" onClick={skip}>
            Skip
          </button>
        )}
        {hands && (
          <div className="seg seg--quiet" role="radiogroup" aria-label="Which hand you play">
            {(
              [
                [[0], 'Right hand'],
                [[1], 'Left hand'],
                [[0, 1], 'Both'],
              ] as const
            ).map(([ids, l]) => (
              <button key={l} role="radio" aria-checked={practise.size === ids.length && ids.every((i) => practise.has(i))} className="seg__item" onClick={() => setPractise(new Set(ids))}>
                {l}
              </button>
            ))}
          </div>
        )}
        {parts && (
          <div className="seg seg--quiet" role="radiogroup" aria-label="Your part">
            {parts.map((id) => (
              <button key={id} role="radio" aria-checked={practise.size === 1 && practise.has(id)} className="seg__item" onClick={() => setPractise(new Set([id]))}>
                {score.tracks.find((t) => t.id === id)?.name ?? `Part ${id + 1}`}
              </button>
            ))}
            {keys && (
              <button role="radio" aria-checked={practise.size === parts.length} className="seg__item" onClick={() => setPractise(new Set(parts))}>
                All
              </button>
            )}
          </div>
        )}
        <label className="field field--inline">
          <span className="field__label">Speed</span>
          <select className="select select--sm" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {[...new Set([0.25, 0.5, 0.75, 1, speed])].sort((a, b) => a - b).map((x) => (
              <option key={x} value={x}>
                {Math.round(x * 100)}%
              </option>
            ))}
          </select>
        </label>
        <label className="field--check pg__check">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
        </label>
        {loop && (
          <>
            {barCount > 1 && (
              <div className="study__bars" role="group" aria-label="Bars to loop">
                <label className="field field--inline">
                  <span className="field__label">From bar</span>
                  <select className="select select--sm" value={firstBar} onChange={(e) => setBars([Number(e.target.value), Math.max(Number(e.target.value), lastBar)])}>
                    {Array.from({ length: barCount }, (_, i) => (
                      <option key={i} value={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field field--inline">
                  <span className="field__label">to</span>
                  <select className="select select--sm" value={lastBar} onChange={(e) => setBars([firstBar, Number(e.target.value)])}>
                    {Array.from({ length: barCount - firstBar }, (_, i) => (
                      <option key={i} value={firstBar + i}>
                        {firstBar + i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <label className="field--check pg__check">
              <input
                type="checkbox"
                checked={ramp}
                onChange={(e) => {
                  setRamp(e.target.checked);
                  passes.current = 0;
                  // There has to be somewhere to climb from.
                  if (e.target.checked && speed >= 1) setSpeed(0.5);
                }}
              />{' '}
              Speed up
            </label>
          </>
        )}
        {mode === 'along' && !loop && canRecord() && (
          <label className="field--check pg__check">
            <input type="checkbox" checked={record} disabled={playing} onChange={(e) => setRecord(e.target.checked)} /> Record me
          </label>
        )}
        {keys && (
          <label className="field--check pg__check">
            <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> Note names
          </label>
        )}
      </div>
      <p ref={statusRef} className="study__status" aria-live="polite">
        {shown
          ? shown === 'take' ? 'Playing your take.' : shown === 'piece' ? 'Playing the piece.' : 'Playing your take with the piece.'
          : waiting
          ? `${heard !== null ? `${missHint(heard, waiting, name)} ` : ''}Play ${waiting.map(name).join(' and ')} to go on.${mic.state === 'on' ? ' The microphone is listening.' : ''}${mic.state === 'denied' || mic.state === 'unsupported' || mic.state === 'error' ? ' The microphone is not available, so play on the fretboard or with a MIDI keyboard.' : ''}`
          : countingIn
            ? 'Counting in…'
            : tally
              ? `${tally.hit} of ${tally.total} notes${tally.miss ? `, ${tally.miss} ${mode === 'along' ? 'wrong' : 'missed'}` : ''}.${tally.last !== undefined ? ` Last time round: ${tally.last}.` : ''}${report ? ` ${timingText(report.offsetMs)}${report.best !== null ? ` Best so far: ${Math.round(report.best * 100)}%.` : ''}` : ''}`
            : mode === 'watch'
              ? 'Watch and listen first. Then choose Play along, or Wait for me to have the music wait for each note.'
              : mode === 'wait'
                ? 'Press Play: the music stops at each of your notes until you play it.'
                : `Press Play and play your ${keys ? (hands ? 'hand' : 'part') : 'part'} in time after a bar of clicks; the app plays the rest.${mic.state === 'on' ? ' Headphones help, as the microphone also hears the speakers.' : mic.state === 'denied' || mic.state === 'unsupported' || mic.state === 'error' ? ' The microphone is not available.' : ''}${bestSoFar !== undefined ? ` Best so far: ${Math.round(bestSoFar * 100)}%.` : ''}`}
      </p>
      {mode === 'along' && !loop && takes.recording && <p className="study__note">Recording. It stays on this device and is gone when you leave the piece.</p>}
      {mode === 'along' && !loop && takes.failed && <p className="notice" role="alert">The take could not be recorded. Check that the microphone is allowed and try again.</p>}
      {mode === 'along' && !loop && takes.take && (
        <div className="study__take" role="group" aria-label="Compare your take">
          <span>Your take:</span>
          {(
            [
              ['take', 'Play it'],
              ['piece', 'Play the piece'],
              ['both', 'Play both'],
            ] as const
          ).map(([what, label]) => (
            <button key={what} className="btn btn--secondary btn--sm" aria-pressed={shown === what} disabled={loading} onClick={() => (shown === what ? stopCompare() : void compare(what))}>
              {shown === what ? 'Stop' : label}
            </button>
          ))}
          <small>Kept only until you leave this piece.</small>
        </div>
      )}
      {report && mode === 'along' && report.weak.length > 0 && barCount > 1 && (
        <p className="study__weak">
          <span>Work on:</span>
          {report.weak.slice(0, 3).map((bar) => (
            <button
              key={bar}
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setLoop(true);
                setBars([bar, bar]);
              }}
            >
              Loop bar {bar + 1}
            </button>
          ))}
        </p>
      )}

      <InstrumentSurface
        input={input}
        instrument={instrument}
        tuning={learnerTrack.tuning}
        surface="notes"
        voice={learnerTrack.voice}
        accidentals={state.accidentals}
        lit={lit}
        neckLit={neckLit}
        keyRange={keys ? range : undefined}
        keyWidth={keys ? keyW : undefined}
        frets={keys ? undefined : Math.min(15, maxFret + 1)}
        compact
        stage={
          keys ? (
            <div className="pg__stage">
              <FallingNotes score={score} beat={beat} lo={range[0]} hi={range[1]} keyWidth={keyW} height={stageW < 560 ? 200 : stageW < 900 ? 260 : 300} dim={mode === 'watch' ? undefined : new Set(score.tracks.map((t) => t.id).filter((id) => !practise.has(id)))} held={() => input.held.keys()} names={names ? name : undefined} />
            </div>
          ) : (
            <StringHighway
              notes={mineNotes}
              beat={beat}
              bpm={score.bpm * speed}
              strings={input.tuning.strings}
              stringNames={input.tuning.strings.map(name)}
              label={(n) => (bowed ? String(fingerFor(instrument, n.fret ?? 0)) : String(n.fret ?? ''))}
              held={() => input.neckLit.keys()}
              waiting={() => waitingRef.current}
            />
          )
        }
      />
      {!keys && (
        <p className="study__legend">
          {bowed ? 'Each note shows the finger to use: 0 is the open string, 1 the first finger.' : 'Each note shows the fret to play, on its string.'}
          {others.length ? ` The app plays the ${others.length > 1 ? 'other parts' : 'other part'}${othersOn}.` : ''}
          {parts ? ` This is a ${parts.length === 2 ? 'duet' : 'piece for several players'}: pick your part above.` : ''}
        </p>
      )}
    </div>
  );
}
