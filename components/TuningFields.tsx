'use client';

import { useState } from 'react';
import { CUSTOM_REACH, INSTRUMENT_BY_ID, customTuningId, getTuning, hasStrings, openTuning, splitTuning, withCapo } from '@/lib/theory/instruments';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { pluck } from '@/lib/audio/synth';
import { IconTrash } from './icons';
import { useWorkbench } from './state';

const OWN = '__own';

/** The tuning menu: the instrument's tunings, then the player's own. A capo stays on when the tuning changes. */
export function TuningSelect({ className, onMakeOwn }: { className: string; onMakeOwn?: () => void }) {
  const { state, dispatch } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  const { base, capo } = splitTuning(state.tuning);
  const kept = state.customTunings[state.instrument] ?? [];
  const own = base.startsWith('custom:') && !kept.includes(base) ? [base, ...kept] : kept;
  if (!hasStrings(state.instrument)) return null; // a piano has one tuning and nothing to choose
  return (
    <label className={className}>
      <span className="field__label">Tuning</span>
      <select
        className="select"
        value={base}
        onChange={(e) => (e.target.value === OWN ? onMakeOwn?.() : dispatch({ type: 'set', patch: { tuning: withCapo(e.target.value, capo), voicingId: null } }))}
      >
        {inst.tunings.map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
        {own.length > 0 && (
          <optgroup label="Your tunings">
            {own.map((id) => (
              <option key={id} value={id}>{getTuning(state.instrument, id).name}</option>
            ))}
          </optgroup>
        )}
        {onMakeOwn && hasStrings(state.instrument) && <option value={OWN}>Make your own…</option>}
      </select>
    </label>
  );
}

/** One menu per string, starting from the tuning in use. */
export function OwnTuning({ open }: { open?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const now = openTuning(state.instrument, state.tuning).strings;
  const [draft, setDraft] = useState<number[] | null>(null);
  const strings = draft?.length === now.length ? draft : now;
  const std = INSTRUMENT_BY_ID.get(state.instrument)!.tunings[0].strings;
  const name = (m: number) => `${noteLabel(noteFromPc(mod12(m), state.accidentals))}${Math.floor(m / 12) - 1}`;
  const kept = state.customTunings[state.instrument] ?? [];
  const id = customTuningId(state.instrument, strings);
  const { capo } = splitTuning(state.tuning);
  const known = INSTRUMENT_BY_ID.get(state.instrument)!.tunings.find((t) => t.strings.join() === strings.join());
  const setKept = (ids: string[], tuning?: string) =>
    dispatch({ type: 'set', patch: { customTunings: { ...state.customTunings, [state.instrument]: ids }, ...(tuning ? { tuning, voicingId: null } : {}) } });

  return (
    <details className="owntuning disclosure" id="own-tuning" open={open}>
      <summary>Make your own tuning</summary>
      <p className="field__hint">Choose the note for each open string, lowest string first.</p>
      <div className="owntuning__strings">
        {strings.map((m, i) => (
          <label key={i} className="owntuning__string">
            <span className="owntuning__num"><span className="sr-only">String </span>{strings.length - i}</span>
            <select
              className="select"
              value={m}
              onChange={(e) => {
                const next = [...strings];
                next[i] = Number(e.target.value);
                setDraft(next);
                pluck(next[i]);
              }}
            >
              {Array.from({ length: CUSTOM_REACH * 2 + 1 }, (_, k) => std[i] + CUSTOM_REACH - k).map((n) => (
                <option key={n} value={n}>{name(n)}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <button
        type="button"
        className="btn btn--secondary btn--sm"
        disabled={!id || (strings.join() === now.join())}
        onClick={() => {
          // Notes that are already one of the instrument's tunings are that tuning, not a second copy of it.
          if (known) setKept(kept, withCapo(known.id, capo));
          else if (id) setKept([id, ...kept.filter((k) => k !== id)].slice(0, 12), withCapo(id, capo));
          setDraft(null);
        }}
      >
        Use this tuning
      </button>
      {kept.length > 0 && (
        <ul className="owntuning__kept">
          {kept.map((k) => (
            <li key={k}>
              <span>{getTuning(state.instrument, k).name}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${getTuning(state.instrument, k).name}`}
                onClick={() => setKept(kept.filter((x) => x !== k), splitTuning(state.tuning).base === k ? withCapo(INSTRUMENT_BY_ID.get(state.instrument)!.tunings[0].id, capo) : undefined)}
              >
                <IconTrash width={18} height={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
