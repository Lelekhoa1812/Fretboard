'use client';

import { useEffect, useRef, useState } from 'react';
import { MAX_BPM, METERS, MIN_BPM, SUBDIVISIONS, clampBpm, setMetronome, startMetronome, stopMetronome, tempoFromTaps, useMetronome } from '@/lib/audio/metronome';
import { IconClose, IconMetronome, IconPlay, IconStop } from './icons';

/** The top bar's metronome: it keeps going with the panel closed, and the button shows the beat. */
export function MetronomeButton() {
  const m = useMetronome();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div className="metro" ref={wrap}>
      <button
        ref={button}
        className="icon-btn"
        aria-label={m.running ? `Metronome, running at ${m.bpm}` : 'Metronome'}
        aria-expanded={open}
        aria-controls="metronome"
        data-running={m.running || undefined}
        onClick={() => setOpen((o) => !o)}
      >
        <IconMetronome className={m.running && m.beat % 2 ? 'metro__icon metro__icon--back' : 'metro__icon'} />
      </button>
      {open && <Panel onClose={() => { setOpen(false); button.current?.focus(); }} />}
    </div>
  );
}

function Panel({ onClose }: { onClose: () => void }) {
  const m = useMetronome();
  const meter = METERS.find((x) => x.id === m.meter)!;
  const taps = useRef<number[]>([]);
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => start.current?.focus(), []);
  return (
    <section id="metronome" className="metro__panel" role="dialog" aria-labelledby="metro-h">
      <div className="metro__head">
        <h2 id="metro-h" className="panel-title">Metronome</h2>
        <button className="icon-btn" aria-label="Close metronome" onClick={onClose}>
          <IconClose />
        </button>
      </div>

      <div className="metro__beats" aria-hidden>
        {Array.from({ length: meter.beats }, (_, i) => (
          <span key={i} className={`metro__beat${i === 0 ? ' metro__beat--one' : ''}${m.beat === i ? ' metro__beat--on' : ''}`} />
        ))}
      </div>

      <div className="metro__tempo">
        <button className="btn btn--secondary" aria-label="Slower by 1" onClick={() => setMetronome({ bpm: m.bpm - 1 })}>−</button>
        <NumberField label="Beats a minute" value={m.bpm} min={MIN_BPM} max={MAX_BPM} big onChange={(bpm) => setMetronome({ bpm })} />
        <button className="btn btn--secondary" aria-label="Faster by 1" onClick={() => setMetronome({ bpm: m.bpm + 1 })}>+</button>
      </div>
      <input
        type="range"
        className="metro__range"
        aria-label="Tempo"
        aria-valuetext={`${m.bpm} beats a minute`}
        min={MIN_BPM}
        max={MAX_BPM}
        value={m.bpm}
        onChange={(e) => setMetronome({ bpm: Number(e.target.value) })}
      />

      <div className="metro__go">
        <button ref={start} className="btn btn--primary" onClick={() => (m.running ? stopMetronome() : startMetronome())}>
          {m.running ? <IconStop width={16} height={16} /> : <IconPlay width={16} height={16} />}
          {m.running ? 'Stop' : 'Start'}
        </button>
        <button
          className="btn btn--secondary"
          onClick={() => {
            taps.current = [...taps.current, performance.now()].slice(-8);
            const bpm = tempoFromTaps(taps.current);
            if (bpm) setMetronome({ bpm });
          }}
        >
          Tap the tempo
        </button>
      </div>

      <div className="metro__row">
        <label className="field">
          <span className="field__label">Time</span>
          <select className="select" value={m.meter} onChange={(e) => setMetronome({ meter: e.target.value, sub: METERS.find((x) => x.id === e.target.value)?.sub ?? 1 })}>
            {METERS.map((x) => <option key={x.id}>{x.id}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field__label">Clicks per beat</span>
          <select className="select" value={m.sub} onChange={(e) => setMetronome({ sub: Number(e.target.value) })}>
            {SUBDIVISIONS.map(([n, label]) => <option key={n} value={n}>{label}</option>)}
          </select>
        </label>
      </div>
      {m.meter === '6/8' && <p className="metro__note">In 6/8 the tempo counts the two main beats, each three quavers long.</p>}
      {m.meter === '7/8' && <p className="metro__note">In 7/8 the tempo counts quavers, grouped 2 + 2 + 3.</p>}

      <label className="check metro__check">
        <input type="checkbox" checked={m.trainer} onChange={(e) => setMetronome({ trainer: e.target.checked, target: e.target.checked && m.target <= m.bpm ? clampBpm(m.bpm + 40) : m.target })} />
        <span>Speed up as I play</span>
      </label>
      {m.trainer && (
        <>
          <div className="metro__row metro__row--three">
            <NumberField label="Raise by" value={m.step} min={1} max={40} onChange={(step) => setMetronome({ step })} />
            <NumberField label="Every (bars)" value={m.bars} min={1} max={32} onChange={(bars) => setMetronome({ bars })} />
            <NumberField label="Stop at" value={m.target} min={MIN_BPM} max={MAX_BPM} onChange={(target) => setMetronome({ target })} />
          </div>
          {m.target <= m.bpm && <p className="metro__note">Already at {m.target}. Lower the tempo or raise “Stop at”.</p>}
        </>
      )}
    </section>
  );
}

/** A number that can be typed freely and settles into range when left. */
export function NumberField({ label, value, min, max, step = 1, big, onChange }: { label: string; value: number; min: number; max: number; step?: number; big?: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const settle = () => {
    if (text !== null) {
      const n = Number(text);
      if (text.trim() && Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)));
    }
    setText(null);
  };
  return (
    <label className={big ? 'field metro__big' : 'field'}>
      <span className="field__label">{label}</span>
      <input
        className="input input--num"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={step}
        value={text ?? value}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          // The arrows and a complete number take effect at once; a half-typed one waits.
          if (e.target.value.trim() && n >= min && n <= max) onChange(n);
        }}
        onBlur={settle}
        onKeyDown={(e) => e.key === 'Enter' && settle()}
      />
    </label>
  );
}
