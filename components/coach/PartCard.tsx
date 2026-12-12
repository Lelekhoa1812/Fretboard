'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { whiteCount } from '@/lib/theory/piano';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { loadVoice } from '@/lib/audio/synth';
import { createPlayer, type Player } from '@/lib/playground/player';
import { openInPlayground, rangeFor, scoreEnd, trackColour, type Score } from '@/lib/playground/score';
import { fingerFor, PART_LEVELS, type PartLevel } from '@/lib/music/parts';
import { FallingNotes } from '../playground/FallingNotes';
import { PlayNeck } from '../playground/PlayNeck';
import { Keyboard } from '../Keyboard';
import { useWorkbench } from '../state';

const LABEL: Record<PartLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' };

export interface PartCardProps {
  title: string;
  by?: string;
  instrument: string;
  parts: Partial<Record<PartLevel, Score>>;
  level?: PartLevel;
  notes?: string[];
  fromMemory?: boolean;
  source?: { site: string; url: string } | null;
  interactive: boolean;
}

/**
 * A song or piece written out for the learner's instrument: falling notes onto a keyboard for
 * piano, the string and finger for each note on a fingerboard for strings and bass. It plays at
 * any speed and opens in the Playground for practice with "Wait for me" and recording.
 */
export function PartCard({ title, by, instrument, parts, level, notes, fromMemory, source, interactive }: PartCardProps) {
  const { state } = useWorkbench();
  const levels = PART_LEVELS.filter((l) => parts[l]);
  const [lv, setLv] = useState<PartLevel>(level && parts[level] ? level : levels[0]);
  const score = parts[lv]!;
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const piano = inst?.family === 'keyboard';
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [loading, setLoading] = useState(false);
  const [quiet, setQuiet] = useState<Set<number>>(new Set());
  const player = useRef<Player | null>(null);
  if (!player.current && typeof window !== 'undefined') player.current = createPlayer(score, { onEnd: () => setPlaying(false) });
  useEffect(() => () => player.current?.dispose(), []);
  useEffect(() => {
    player.current?.pause();
    setPlaying(false);
    player.current?.setScore(score);
    player.current?.play(0);
    player.current?.pause();
  }, [score]);
  useEffect(() => player.current?.setSpeed(speed), [speed]);
  useEffect(() => player.current?.setLoop(loop ? [0, scoreEnd(score)] : null), [loop, score]);
  useEffect(() => player.current?.setSilent(quiet), [quiet]);
  const beat = () => player.current?.beat() ?? 0;

  const play = async () => {
    const p = player.current!;
    if (playing) {
      p.pause();
      setPlaying(false);
      return;
    }
    setLoading(true);
    await Promise.all([...new Set(score.tracks.map((t) => t.voice))].map(loadVoice));
    setLoading(false);
    const from = p.beat() >= scoreEnd(score) - 0.01 ? 0 : p.beat();
    p.play(from);
    setPlaying(true);
  };

  // What sounds now: lit keys or positions, refreshed per frame while playing.
  const [now, setNow] = useState<Score['notes']>([]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let sig = '';
    const tick = () => {
      const b = beat();
      const on = score.notes.filter((n) => n.start <= b && b < n.start + n.dur - 0.02);
      const s = on.map((n) => `${n.track}:${n.midi}`).join(',');
      if (s !== sig) {
        sig = s;
        setNow(on);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, score]);
  useEffect(() => {
    if (!playing) setNow([]);
  }, [playing]);

  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(520);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const range = useMemo(() => rangeFor(score.notes), [score]);
  const keyW = Math.max(12, Math.min(30, w / whiteCount(range[0], range[1])));
  const lit = useMemo(() => {
    const m = new Map<number, string | true>();
    for (const n of now) m.set(n.midi, trackColour(score.tracks.findIndex((t) => t.id === n.track)));
    return m;
  }, [now, score]);

  // Strings: the part's own track (track 0) on the fingerboard, finger numbers on the pads in use.
  const own = score.notes.filter((n) => n.track === 0 && n.string !== undefined);
  const maxFret = Math.max(4, ...own.map((n) => n.fret ?? 0));
  const neckLit = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of now) if (n.track === 0 && n.string !== undefined) m.set(`${n.string}:${n.fret}`, trackColour(0));
    return m;
  }, [now]);
  const labels = useMemo(() => {
    const m = new Map<string, string>();
    for (const n of own) m.set(`${n.string}:${n.fret}`, inst?.family === 'bowed' ? String(fingerFor(instrument, n.fret!)) : String(n.fret));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score]);
  const strings = inst?.tunings[0].strings ?? [];
  const nameOf = (m: number) => `${noteLabel(noteFromPc(mod12(m), state.accidentals))}${Math.floor(m / 12) - 1}`;
  const current = now.filter((n) => n.track === 0);
  const what = current.length
    ? current
        .map((n) =>
          n.string !== undefined
            ? `${nameOf(n.midi)}: ${noteLabel(noteFromPc(mod12(strings[n.string]), state.accidentals))} string, ${n.fret === 0 ? 'open' : inst?.family === 'bowed' ? `finger ${fingerFor(instrument, n.fret!)}` : `fret ${n.fret}`}`
            : nameOf(n.midi),
        )
        .join(' + ')
    : null;

  return (
    <div className="card part" aria-label={`${title}${by ? ` by ${by}` : ''}, ${inst?.name.toLowerCase() ?? ''} part`}>
      <div className="part__head">
        <div>
          <h3 className="part__title">{title}</h3>
          <p className="part__by">
            {by ? `${by} · ` : ''}
            {inst?.name ?? 'Piano'} part{fromMemory ? ' · from memory, unchecked' : ''}
            {source ? (
              <>
                {' · arranged from '}
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.site}
                </a>
              </>
            ) : null}
          </p>
        </div>
        {levels.length > 1 && (
          <div className="seg seg--quiet" role="radiogroup" aria-label="Level">
            {levels.map((l) => (
              <button key={l} role="radio" aria-checked={lv === l} className="seg__item" onClick={() => setLv(l)}>
                {LABEL[l]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div ref={wrap} className="part__stage">
        {piano ? (
          <div className="part__piano">
            <FallingNotes score={score} beat={beat} lo={range[0]} hi={range[1]} keyWidth={keyW} height={200} dim={quiet.size ? quiet : undefined} />
            <Keyboard lo={range[0]} hi={range[1]} keyWidth={keyW} height={80} lit={lit} accidentals={state.accidentals} label={`${title}: keys lit as they play`} onPress={() => {}} onRelease={() => {}} />
          </div>
        ) : (
          <PlayNeck instrument={instrument} tuning={inst?.tunings[0].id ?? 'standard'} frets={Math.min(12, maxFret + 1)} cellWidth={34} accidentals={state.accidentals} lit={neckLit} labels={labels} onPress={() => {}} onRelease={() => {}} />
        )}
      </div>
      <p className="part__now" aria-live="off">
        {what ?? (piano ? 'Yellow is the right hand, pink the left.' : inst?.family === 'bowed' ? 'Numbers on the fingerboard are fingers: 0 open, 1 to 4.' : 'Numbers on the fingerboard are frets.')}
      </p>

      <div className="part__bar">
        <button className="btn btn--primary btn--sm" onClick={play} disabled={loading}>
          {loading ? 'Loading…' : playing ? 'Pause' : 'Play'}
        </button>
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => {
            player.current?.pause();
            player.current?.play(0);
            player.current?.pause();
            setPlaying(false);
          }}
        >
          From the start
        </button>
        <label className="field field--inline">
          <span className="sr-only">Speed</span>
          <select className="select select--sm" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Speed">
            {[0.5, 0.75, 1].map((x) => (
              <option key={x} value={x}>
                {Math.round(x * 100)}%
              </option>
            ))}
          </select>
        </label>
        <label className="field--check pg__check">
          <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
        </label>
        {score.tracks.length > 1 && (
          <span className="part__tracks">
            {score.tracks.map((t, i) => (
              <label key={t.id} className="field--check pg__check">
                <input
                  type="checkbox"
                  checked={!quiet.has(t.id)}
                  onChange={(e) =>
                    setQuiet((q) => {
                      const n = new Set(q);
                      if (e.target.checked) n.delete(t.id);
                      else n.add(t.id);
                      return n;
                    })
                  }
                />{' '}
                <span className="pg__swatch" style={{ background: trackColour(i) }} aria-hidden /> {t.name}
              </label>
            ))}
          </span>
        )}
        {interactive && (
          <button
            className="btn btn--ghost btn--sm part__open"
            onClick={() => {
              player.current?.pause();
              setPlaying(false);
              openInPlayground(structuredClone(score));
            }}
          >
            Practise in the Playground
          </button>
        )}
      </div>
      {notes && notes.length > 0 && (
        <ul className="part__notes">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
