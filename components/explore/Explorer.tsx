'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CHORD_QUALITIES, chordOnPc, parseChordSymbol } from '@/lib/theory/chords';
import { INSTRUMENT_BY_ID, MAX_CAPO, getTuning, hasStrings, placeName, splitTuning, stepWord, takesCapo, withCapo } from '@/lib/theory/instruments';
import { noteFromPc, noteLabel, pc as pcOf } from '@/lib/theory/notes';
import { SCALE_TYPES } from '@/lib/theory/scales';
import type { Voicing } from '@/lib/theory/voicings';
import { computeDisplay, degreeName, inversionName, inversionOf, keyChords, typesetInterval, type Display } from '@/lib/display';
import { scaleOnPc, SCALE_BY_ID } from '@/lib/theory/scales';
import { holdNote, strum } from '@/lib/audio/synth';
import { pianoChord } from '@/lib/theory/piano';
import { logEvent } from '@/lib/progress/store';
import { Fretboard } from '../Fretboard';
import { Keyboard } from '../Keyboard';
import { shareQuery } from '@/lib/share';
import { IconLink, IconPlay, IconPlus, IconReset } from '../icons';
import { useWorkbench, type View } from '../state';
import { CircleOfFifths } from './CircleOfFifths';
import { NoteTrainer } from './NoteTrainer';
import { ProgressionBar } from './ProgressionBar';
import { useShell } from '../shell';
import { TuneButton } from '../TuneButton';
import { Acc, typeset } from '../Typeset';

const VIEWS: { id: View; label: string }[] = [
  { id: 'chords', label: 'Chords' },
  { id: 'scales', label: 'Scales' },
  { id: 'keys', label: 'Keys' },
  { id: 'notes', label: 'Notes' },
];

function useOrientation() {
  const [o, setO] = useState<'horizontal' | 'vertical'>('horizontal');
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 719px)');
    const apply = () => setO(mq.matches ? 'vertical' : 'horizontal');
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  return o;
}

export function Explorer() {
  const { state, dispatch } = useWorkbench();
  const display = useMemo(() => computeDisplay(state), [state]);
  const orientation = useOrientation();
  const fingeringsFirst = orientation === 'vertical' && state.view === 'chords' && !!display.voicings;

  // Light activity logging for the practice log: one event per distinct focus.
  useEffect(() => {
    const t = setTimeout(() => logEvent({ type: 'explore', view: state.view, focus: display.focusText, rootPc: state.view === 'notes' ? undefined : state.rootPc }), 1500);
    return () => clearTimeout(t);
  }, [display.focusText, state.view, state.rootPc]);

  if (state.training)
    return (
      <div className="explorer">
        <NoteTrainer orientation={orientation} wrap={NeckWrap} />
      </div>
    );

  return (
    <section className="explorer" aria-labelledby="focus-title">
      <div className="explorer__bar">
        <div className="seg" role="group" aria-label="What to explore">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              aria-pressed={state.view === v.id}
              className="seg__item"
              onClick={() => dispatch({ type: 'view', view: v.id })}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <TitleBlock display={display} />

      <Pickers display={display} />

      {/* On a phone the neck runs down the page, so the shapes to hold come first rather than two screens below it. */}
      {fingeringsFirst && <Voicings display={display} row />}

      {display.keys ? (
        <PianoKeys display={display} />
      ) : (
        <NeckWrap orientation={orientation}>
          <Fretboard
            display={display}
            orientation={orientation}
            interactive={state.view === 'notes'}
            onTap={(s, f) => {
              dispatch({ type: 'tap', key: `${s}:${f}` });
              const tuning = getTuning(state.instrument, state.tuning);
              strum([tuning.strings[s] + f], { gapMs: 0 });
            }}
          />
        </NeckWrap>
      )}

      {state.view === 'chords' && display.keys && display.chord && <Inversions display={display} />}
      {state.view === 'chords' && display.voicings && !fingeringsFirst && <Voicings display={display} />}
      {state.view === 'keys' && (
        <div className="keysplit">
          <CircleOfFifths />
          <KeyTable />
        </div>
      )}
      {state.view === 'notes' && <NotesTools display={display} />}
      <ProgressionBar />
    </section>
  );
}

/** A note name as a screen reader should say it: some read "♭" as a symbol name or skip it. */
const spoken = (name: string) => name.replace(/♭/g, ' flat').replace(/♯/g, ' sharp');

function TitleBlock({ display }: { display: Display }) {
  const { state, dispatch } = useWorkbench();
  // Strings play the shape shown; the piano plays the inversion shown.
  const shape = display.voicing ?? display.voicings?.[0];
  const tones = display.chord?.tones ?? [];
  const heard = shape ? shape.notes.map((n) => n.midi) : display.keys && tones.length ? pianoChord(tones.map((t) => t.pc), tones[0].pc, Math.min(inversionOf(state), tones.length - 1)) : null;
  return (
    <header className="title">
      <div className="title__main">
        <h1 id="focus-title" className="title__name">
          {display.symbol ? (
            <>
              <span className="title__symbol">{typeset(display.symbol)}</span>
              <span className="sr-only">, </span>
            </>
          ) : null}
          <span className={display.symbol ? 'title__long' : 'title__symbol'}>{typeset(display.title)}</span>
        </h1>
        <p className="title__sub">
          {display.subtitle}
          {(state.caption || state.range || state.voicingId || state.coachNotes) && (
            <button className="link" onClick={() => dispatch({ type: 'set', patch: { caption: null, range: null, voicingId: null, coachNotes: null } })}>
              <IconReset width={16} height={16} /> {hasStrings(state.instrument) ? 'Show whole neck' : 'Reset the keys'}
            </button>
          )}
        </p>
      </div>
      {(
        <ol className="legend" aria-label="Notes and degrees">
          {display.legend.map((l, i) => (
            <li key={i} className={`legend__item legend__item--${l.role}`}>
              {l.interval && <span className="legend__deg" aria-hidden>{typesetInterval(l.interval)}</span>}
              <span className="legend__note">{typeset(l.label)}</span>
              {l.interval && <span className="sr-only">, {degreeName(l.interval)}</span>}
            </li>
          ))}
        </ol>
      )}
      <div className="title__play">
      <TuneButton className="btn btn--ghost" />
      <CopyLink />
      {heard && state.view === 'chords' && (
        <button
          className="btn btn--secondary"
          onClick={() => {
            strum(heard, shape ? {} : { gapMs: 0 });
            logEvent({ type: 'play', focus: display.focusText, rootPc: state.rootPc });
          }}
        >
          <IconPlay width={16} height={16} /> Hear it
        </button>
      )}
      </div>
    </header>
  );
}

/** Copies a link that opens exactly this on someone else's screen. */
function CopyLink() {
  const { state } = useWorkbench();
  const { toast } = useShell();
  return (
    <button
      className="btn btn--ghost title__link"
      aria-label="Copy link"
      onClick={async () => {
        const url = `${window.location.origin}/?${shareQuery(state)}`;
        try {
          await navigator.clipboard.writeText(url);
          toast('Link copied');
        } catch {
          window.prompt('Copy this link:', url); // clipboard blocked: hand it over to copy by hand
        }
      }}
    >
      <IconLink width={16} height={16} /> <span className="title__linktext">Copy link</span>
    </button>
  );
}

function CapoField() {
  const { state, dispatch } = useWorkbench();
  if (!takesCapo(state.instrument)) return null;
  return (
    <label className="field">
      <span className="field__label">Capo</span>
      <select
        className="select"
        value={splitTuning(state.tuning).capo}
        onChange={(e) => dispatch({ type: 'set', patch: { tuning: withCapo(state.tuning, Number(e.target.value)), voicingId: null, range: null, tapped: [] } })}
      >
        <option value={0}>None</option>
        {Array.from({ length: MAX_CAPO }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>Fret {n}</option>
        ))}
      </select>
    </label>
  );
}

function Pickers({ display }: { display: Display }) {
  const { state, dispatch } = useWorkbench();
  const roots = Array.from({ length: 12 }, (_, i) => i);
  const rootLabel = (p: number) => {
    if (p === state.rootPc && display.chord && p === display.chord.tones[0].pc) return noteLabel(display.chord.root);
    if (p === state.rootPc && (state.view === 'scales' || state.view === 'keys')) {
      const t = SCALE_BY_ID.get(state.view === 'keys' ? state.keyScale : state.scaleType);
      if (t) return noteLabel(scaleOnPc(p, t, state.accidentals).root);
    }
    return noteLabel(noteFromPc(p, state.accidentals));
  };
  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  const frets = Math.min(state.frets, inst.maxFrets - splitTuning(state.tuning).capo);
  const positions = [[0, 4], [2, 6], [4, 8], [5, 9], [7, 11], [9, 13], [12, 16]].filter(([, b]) => b <= frets) as [number, number][];

  if (state.view === 'notes') {
    return (
      <div className="pickers">
        <fieldset className="roots">
          <legend className="pickers__label">Notes</legend>
          {roots.map((p) => (
            <button key={p} className="root" aria-label={spoken(noteLabel(noteFromPc(p, state.accidentals)))} aria-pressed={state.notePcs.includes(p)} onClick={() => dispatch({ type: 'toggleNote', pc: p })}>
              <Acc>{noteLabel(noteFromPc(p, state.accidentals))}</Acc>
            </button>
          ))}
        </fieldset>
        <div className="pickers__row">
          <CapoField />
          <button className="btn btn--secondary pickers__game" onClick={() => dispatch({ type: 'set', patch: { training: true } })}>
            Practise finding notes
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pickers">
      <fieldset className="roots">
        <legend className="pickers__label">{state.view === 'keys' ? 'Tonic' : 'Root'}</legend>
        {roots.map((p) => (
          <button key={p} className="root" aria-label={spoken(rootLabel(p))} aria-pressed={state.rootPc === p} onClick={() => dispatch({ type: 'root', pc: p })}>
            <Acc>{rootLabel(p)}</Acc>
          </button>
        ))}
      </fieldset>
      <div className="pickers__row">
        {state.view === 'chords' && (
          <label className="field">
            <span className="field__label">Quality</span>
            <select
              className="select"
              value={state.chordQuality}
              onChange={(e) => dispatch({ type: 'set', patch: { chordQuality: e.target.value, voicingId: null, caption: null } })}
            >
              {groupBy(CHORD_QUALITIES, (q) => q.family).map(([family, qs]) => (
                <optgroup key={family} label={family}>
                  {qs.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.symbol || 'maj'} — {q.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {(state.view === 'scales' || state.view === 'keys') && (
          <label className="field">
            <span className="field__label">{state.view === 'keys' ? 'Mode' : 'Scale'}</span>
            <select
              className="select"
              value={state.view === 'keys' ? state.keyScale : state.scaleType}
              onChange={(e) =>
                dispatch({ type: 'set', patch: state.view === 'keys' ? { keyScale: e.target.value } : { scaleType: e.target.value, caption: null } })
              }
            >
              {groupBy(
                SCALE_TYPES.filter((t) => state.view !== 'keys' || t.heptatonic),
                (t) => t.family,
              ).map(([family, ts]) => (
                <optgroup key={family} label={family}>
                  {ts.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {state.view === 'keys' && (
          <label className="check">
            <input type="checkbox" checked={state.keySevenths} onChange={(e) => dispatch({ type: 'set', patch: { keySevenths: e.target.checked } })} />
            <span>Seventh chords</span>
          </label>
        )}
        {state.view !== 'keys' && hasStrings(state.instrument) && (
          <label className="field">
            <span className="field__label">Hand position</span>
            <select
              className="select"
              disabled={!!state.voicingId}
              value={state.voicingId ? 'shape' : state.range ? state.range.join('-') : 'all'}
              onChange={(e) => {
                const v = e.target.value;
                dispatch({ type: 'set', patch: { range: v === 'all' ? null : (v.split('-').map(Number) as [number, number]) } });
              }}
            >
              {state.voicingId && <option value="shape">Set by the fingering</option>}
              <option value="all">Whole neck</option>
              {positions.map(([a, b]) => (
                <option key={a} value={`${a}-${b}`}>
                  {inst.family === 'bowed' ? 'Semitones' : 'Frets'} {a}–{b}
                </option>
              ))}
              {state.range && !positions.some(([a, b]) => a === state.range![0] && b === state.range![1]) && (
                <option value={state.range.join('-')}>{inst.family === 'bowed' ? 'Semitones' : 'Frets'} {state.range[0]}–{state.range[1]}</option>
              )}
            </select>
          </label>
        )}
        <CapoField />
      </div>
    </div>
  );
}

function Voicings({ display, row = false }: { display: Display; row?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const voicings = display.voicings ?? [];
  const family = INSTRUMENT_BY_ID.get(state.instrument)?.family;
  const bowed = family === 'bowed';
  const capo = takesCapo(state.instrument) ? splitTuning(state.tuning).capo : 0;
  const step = stepWord(family);
  if (!voicings.length)
    return (
      <p className="empty">
        No playable voicing within {state.frets} {step}s. Show more {step}s in Settings, or try another quality.
      </p>
    );
  return (
    <section className={row ? 'voicings voicings--row' : 'voicings'} aria-labelledby="voicings-h">
      <h2 id="voicings-h" className="section-h">
        Fingerings{row && voicings.length > 2 && <span className="voicings__more"> · {voicings.length}, swipe for more</span>}
      </h2>
      {capo > 0 && display.chord && (
        <p className="voicings__note">
          Counted from the capo: {typeset(display.chord.label)} is played with {typeset(chordOnPc((state.rootPc - capo + 12) % 12, display.chord.quality, state.accidentals).label)} shapes.
        </p>
      )}
      {bowed && (
        <p className="voicings__note">Bow two neighbouring strings at a time, or one string after another.</p>
      )}
      <ul className="voicings__list">
        {voicings.map((v) => (
          <li key={v.id}>
            <button
              className="vcard"
              aria-pressed={state.voicingId === v.id}
              onClick={() => {
                dispatch({ type: 'set', patch: { voicingId: state.voicingId === v.id ? null : v.id, caption: null } });
                strum(v.notes.map((n) => n.midi));
                logEvent({ type: 'play', focus: `${display.chord?.symbol} ${v.id}`, rootPc: state.rootPc });
              }}
              aria-label={`${display.chord?.label} fingering ${v.id.replace(/-/g, ' ')}${v.tags.length ? `, ${v.tags.join(', ')}` : ''}`}
            >
              <ChordBox voicing={v} strings={v.frets.length} />
              <span className="vcard__meta">
                <span className="vcard__frets">{v.id.replace(/-/g, ' ')}</span>
                <span className="vcard__tags">{v.tags.length ? v.tags.join(' · ') : v.baseFret > 1 ? placeName(family, v.baseFret) : 'open position'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A classic chord box: strings vertical, frets horizontal, four frets tall. */
export function ChordBox({ voicing, strings }: { voicing: Voicing; strings: number }) {
  const gap = 14;
  const rowH = 16;
  const left = 14;
  const top = 18;
  const w = left * 2 + gap * (strings - 1);
  const fretted = voicing.frets.filter((f): f is number => f !== null && f > 0);
  const hasOpen = voicing.frets.some((f) => f === 0);
  // With an open string the diagram must start at the nut; otherwise at the lowest fretted fret.
  const start = hasOpen || !fretted.length || Math.min(...fretted) <= 2 ? 1 : Math.min(...fretted);
  // Four frets tall, or taller when a shape with open strings reaches further up, so no dot falls off the box.
  const rows = Math.max(4, fretted.length ? Math.max(...fretted) - start + 1 : 0);
  const h = top + rowH * rows + 8;
  const showNut = start === 1;
  return (
    <svg viewBox={`0 0 ${w + 12} ${h}`} width={w + 12} height={h} aria-hidden className="box">
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line key={r} x1={left} x2={left + gap * (strings - 1)} y1={top + r * rowH} y2={top + r * rowH} className={r === 0 && showNut ? 'box__nut' : 'box__fret'} />
      ))}
      {Array.from({ length: strings }, (_, s) => (
        <line key={s} y1={top} y2={top + rowH * rows} x1={left + s * gap} x2={left + s * gap} className="box__string" />
      ))}
      {!showNut && (
        <text x={left + gap * (strings - 1) + 12} y={top + rowH * 0.7} className="box__pos">{start}</text>
      )}
      {voicing.barre && voicing.barre.to - voicing.barre.from >= 1 && (
        <rect
          x={left + voicing.barre.from * gap - 3}
          width={(voicing.barre.to - voicing.barre.from) * gap + 6}
          y={top + (voicing.barre.fret - start) * rowH + rowH / 2 - 5}
          height={10}
          rx={5}
          className="box__barre"
        />
      )}
      {voicing.frets.map((f, s) => {
        const x = left + s * gap;
        if (f === null) return <text key={s} x={x} y={top - 6} textAnchor="middle" className="box__mute">×</text>;
        if (f === 0) return <circle key={s} cx={x} cy={top - 9} r={3.5} className="box__open" />;
        const y = top + (f - start) * rowH + rowH / 2;
        const isRoot = voicing.notes.find((n) => n.string === s)?.interval === '1';
        return <ellipse key={s} cx={x} cy={y} rx={5.6} ry={4.4} transform={`rotate(-18 ${x} ${y})`} className={isRoot ? 'box__head box__head--root' : 'box__head'} />;
      })}
    </svg>
  );
}

function KeyTable() {
  const { state, dispatch } = useWorkbench();
  const { revealNeck, toast } = useShell();
  const chords = keyChords(state);
  if (!chords.length) return null;
  return (
    <section aria-labelledby="keys-h">
      <h2 id="keys-h" className="section-h">Chords in this key</h2>
      <table className="ktable">
        <thead>
          <tr>
            <th scope="col">Degree</th>
            <th scope="col">Chord</th>
            <th scope="col">Function</th>
            <th scope="col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {chords.map((d) => (
            <tr key={d.degree}>
              <td className="ktable__roman">{d.roman}</td>
              <td className="ktable__chord">{typeset(d.chord.label)}</td>
              <td className="ktable__fn">{d.function}</td>
              <td className="ktable__act">
                <button
                  className="btn btn--ghost btn--sm"
                  aria-label={`Show ${spoken(d.chord.label)}`}
                  onClick={() => {
                    dispatch({
                      type: 'set',
                      patch: { view: 'chords', rootPc: pcOf(d.chord.root), chordQuality: d.chord.quality.id, voicingId: null, caption: `${d.roman} in ${noteLabel(noteFromPc(state.rootPc, state.accidentals))}`, range: null },
                    });
                    revealNeck();
                  }}
                >
                  Show
                </button>
                <button
                  className="btn btn--ghost btn--sm"
                  aria-label={`Add ${spoken(d.chord.label)} to progression`}
                  onClick={() => {
                    const prev = state.progression;
                    const n = Math.min(16, (prev?.chords.length ?? 0) + 1);
                    toast(`Added ${d.chord.label} · ${n} chord${n === 1 ? '' : 's'} in the progression`);
                    dispatch({
                      type: 'set',
                      patch: {
                        progression: {
                          title: prev?.title ?? 'My progression',
                          key: prev?.key,
                          bpm: prev?.bpm ?? 80,
                          beatsPerChord: prev?.beatsPerChord ?? 4,
                          chords: [...(prev?.chords ?? []), d.chord.symbol].slice(-16),
                        },
                      },
                    });
                  }}
                >
                  <IconPlus width={16} height={16} /> Add
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function NotesTools({ display }: { display: Display }) {
  const { state, dispatch } = useWorkbench();
  const has = state.notePcs.length + state.tapped.length > 0;
  if (!has) return null;
  return (
    <section className="notes-tools" aria-live="polite">
      {display.identified && display.identified.length > 0 ? (
        <p className="notes-tools__id">
          These notes read as <strong>{typeset(display.identified[0].label)}</strong>
          {display.identified.length > 1 && <> (or {typeset(display.identified.slice(1).map((i) => i.label).join(', '))})</>}.{' '}
          <button
            className="link"
            onClick={() => {
              const c = parseChordSymbol(display.identified![0].symbol)!;
              dispatch({ type: 'set', patch: { view: 'chords', rootPc: pcOf(c.root), chordQuality: c.quality.id, voicingId: null, caption: null } });
            }}
          >
            Open as chord
          </button>
        </p>
      ) : (
        <p className="notes-tools__hint">Add another note and Fretboard names the chord.</p>
      )}
      {has && (
        <button className="btn btn--ghost btn--sm" onClick={() => dispatch({ type: 'clearNotes' })}>
          Clear notes
        </button>
      )}
    </section>
  );
}

function groupBy<T>(xs: T[], key: (x: T) => string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m.entries()];
}


/** Scroll container for the horizontal neck that fades its edge while more frets are off-screen. */
function NeckWrap({ orientation, children }: { orientation: 'horizontal' | 'vertical'; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      setOverflow(el.scrollWidth > el.clientWidth + 2);
      setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 4);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    el.addEventListener('scroll', check, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', check);
    };
  }, []);
  return (
    <div ref={ref} className="neck-wrap" data-orientation={orientation} data-overflow={overflow || undefined} data-scrolled-end={atEnd || undefined}>
      {children}
    </div>
  );
}

/**
 * The piano in place of the neck: any key plays while held; in the notes view a press also
 * marks the key, so the chord it makes is named.
 */
function PianoKeys({ display }: { display: Display }) {
  const { state, dispatch } = useWorkbench();
  const held = useRef(new Map<number, { stop: () => void }>());
  const [lit, setLit] = useState<Map<number, true>>(new Map());
  useEffect(() => () => held.current.forEach((h) => h.stop()), []);
  return (
    <div className="neck-wrap neck-wrap--keys">
      <Keyboard
        lo={36}
        hi={84}
        marks={display.keys}
        lit={lit}
        labels={state.labels}
        accidentals={state.accidentals}
        height={170}
        label={`Piano showing ${display.focusText}`}
        onPress={(m) => {
          held.current.get(m)?.stop();
          held.current.set(m, holdNote(m));
          setLit((l) => new Map(l).set(m, true));
          if (state.view === 'notes') dispatch({ type: 'tap', key: `k:${m}` });
        }}
        onRelease={(m) => {
          held.current.get(m)?.stop();
          held.current.delete(m);
          setLit((l) => {
            const n = new Map(l);
            n.delete(m);
            return n;
          });
        }}
      />
    </div>
  );
}

function Inversions({ display }: { display: Display }) {
  const { state, dispatch } = useWorkbench();
  const chord = display.chord!;
  const now = inversionOf(state);
  const n = Math.min(4, new Set(chord.tones.map((t) => t.pc)).size);
  return (
    <section className="voicings" aria-labelledby="inv-h">
      <h2 id="inv-h" className="section-h">Inversions</h2>
      <div className="seg" role="radiogroup" aria-label="Inversion">
        {Array.from({ length: n }, (_, i) => (
          <button
            key={i}
            role="radio"
            aria-checked={now === i}
            aria-label={inversionName(i)}
            className="seg__item"
            onClick={() => {
              dispatch({ type: 'set', patch: { voicingId: i ? `inv${i}` : null, caption: null } });
              const midis = pianoChord(chord.tones.map((t) => t.pc), chord.tones[0].pc, i);
              strum(midis, { gapMs: 0 });
            }}
          >
            {/* On a phone "Root, First, Second, Third" fit on one line; the heading says of what. */}
            {inversionName(i).split(' ')[0]}<span className="inversion__word"> {inversionName(i).split(' ')[1]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
