'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { VOICES, type VoiceFamily } from '@/lib/audio/voices';
import { loadVoice } from '@/lib/audio/synth';
import { isBlack } from '@/lib/theory/piano';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from '@/lib/theory/notes';
import { keyCap } from '@/lib/playground/typing';
import { Keyboard } from '../Keyboard';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { PlayNeck } from './PlayNeck';
import type { InstrumentInput, Surface } from './useInstrumentInput';

export const SOUND_FAMILIES: [VoiceFamily, string][] = [
  ['keys', 'Keyboards'],
  ['plucked', 'Plucked strings'],
  ['bowed', 'Bowed strings'],
  ['wind', 'Wind and brass'],
  ['percussion', 'Tuned percussion'],
];

export function SoundSelect({ value, onChange, label = 'Sound' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="field field--inline">
      <span className="field__label">{label}</span>
      <select
        className="select select--sm"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          void loadVoice(e.target.value);
        }}
      >
        {SOUND_FAMILIES.map(([fam, l]) => (
          <optgroup key={fam} label={l}>
            {VOICES.filter((v) => v.family === fam).map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/** Whether the device has a real keyboard and mouse, so computer-key hints are worth showing. */
export function useFinePointer() {
  const [fine, setFine] = useState(true);
  useEffect(() => {
    const q = window.matchMedia('(any-pointer: fine)');
    setFine(q.matches);
    const on = () => setFine(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return fine;
}

/** The highest key when `whites` white keys are shown from `lo`. */
function hiFor(lo: number, whites: number) {
  let m = lo;
  let n = isBlack(lo) ? 0 : 1;
  while (n < whites && m < 108) {
    m++;
    if (!isBlack(m)) n++;
  }
  return m;
}

interface Props {
  input: InstrumentInput;
  instrument: string;
  tuning: string;
  surface: Surface;
  /** Offer Notes or Chords; left out, the surface is fixed. */
  onSurface?: (s: Surface) => void;
  voice: string;
  /** Offer a sound picker; left out, the sound is fixed. */
  onVoice?: (v: string) => void;
  accidentals: AccidentalPreference;
  /** More keys or strings to light (playback, notes waited for), on top of what is held. */
  lit?: Map<number, string | true>;
  neckLit?: Map<string, string>;
  /** Labels on the strings (finger numbers in a lesson) in place of computer keys. */
  neckLabels?: Map<string, string>;
  /** A fixed stretch of keyboard, to line up with falling notes; otherwise it fits the screen. */
  keyRange?: [number, number];
  keyWidth?: number;
  frets?: number;
  /** Drawn just above a keyboard, in the same scroll (falling notes). */
  stage?: ReactNode;
  /** Shorter instrument, for when a stage sits above it. */
  compact?: boolean;
}

/**
 * The instrument to play, large: a keyboard or a fingerboard, or chord pads, with only the
 * controls that instrument needs and one line saying how to play it.
 */
export function InstrumentSurface({ input, instrument, tuning, surface, onSurface, voice, onVoice, accidentals, lit, neckLit, neckLabels, keyRange, keyWidth, frets, stage, compact }: Props) {
  const { toast } = useShell();
  // Chord numerals (I, IV, V) on the pads only for a player who asked for degrees on the neck.
  const degrees = useWorkbench().state.labels === 'intervals';
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const fine = useFinePointer();
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const name = (m: number) => noteLabel(noteFromPc(mod12(m), accidentals));
  const allLit = new Map<number, string | true>(lit ?? []);
  for (const [k, c] of input.held) allLit.set(k, c);
  const allNeck = new Map<string, string>(neckLit ?? []);
  for (const [k, c] of input.neckLit) allNeck.set(k, c);

  // A keyboard that fits: keys about 34px wide (wider on a phone, for fingers), starting an octave
  // below the typing octave when there is room for it.
  const whites = Math.max(10, Math.min(36, Math.floor(w / (w < 520 ? 30 : 34))));
  const lo = keyRange?.[0] ?? Math.max(21, (input.octave + (whites >= 20 ? 0 : 1)) * 12);
  const hi = keyRange?.[1] ?? hiFor(lo, whites);
  const kw = keyWidth ?? Math.floor(w / whites);
  const nFrets = frets ?? 12;
  const cell = Math.max(36, Math.min(84, Math.floor((w - 32) / (nFrets + 1))));

  const topNames = Array.from({ length: Math.min(4, input.topString + 1) }, (_, r) => name(input.tuning.strings[input.topString - r]));
  const how =
    surface === 'chords'
      ? fine
        ? 'Tap a pad, or press 1 to 7 on your computer keyboard (hold Shift for a seventh chord).'
        : 'Tap a pad to play its chord.'
      : input.keys
        ? null
        : fine
          ? null
          : inst?.family === 'bowed' ? 'Press a string anywhere along it; slide to change the note.' : 'Press a string at a fret; slide along it to change the note.';

  // How to play from the computer keyboard: one line above the instrument, or folded away below
  // it when a stage (falling notes, a highway) needs the room.
  const typingText =
    surface !== 'notes' || !fine ? null : input.keys ? (
      <>
        Click the keys, or type: <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> <kbd>F</kbd>… are the white keys from C{input.octave}, <kbd>W</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd> <kbd>U</kbd> the black keys, <kbd>Z</kbd> <kbd>X</kbd> change octave, <kbd>C</kbd> <kbd>V</kbd> play softer or louder. The letters are on the keys.
      </>
    ) : (
      <>
        Click a string {inst?.family === 'bowed' ? 'anywhere along it' : 'at a fret'}, or type: each row of your keyboard is a string, <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>… the {topNames[0]} string{topNames[1] ? <>, <kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd>… the {topNames[1]} string</> : null}, and so on down. The letters are on the {input.keys ? 'keys' : 'strings'}.
      </>
    );
  const typing = typingText && <p className="inst__how">{typingText}</p>;

  return (
    <div className="inst">
      <div className="inst__bar">
        {onSurface && (
          <div className="seg seg--quiet" role="radiogroup" aria-label="Play notes or chords">
            {(
              [
                ['notes', 'Notes'],
                ['chords', 'Chords'],
              ] as const
            ).map(([s, l]) => (
              <button key={s} role="radio" aria-checked={surface === s} className="seg__item" onClick={() => onSurface(s)}>
                {l}
              </button>
            ))}
          </div>
        )}
        {onVoice && <SoundSelect value={voice} onChange={onVoice} />}
        {surface === 'notes' && input.keys && (
          <>
            <span className="inst__ctl">
              Octave
              <button className="icon-btn icon-btn--sm" aria-label="Octave down" onClick={() => input.setOctave((o) => Math.max(1, o - 1))}>
                −
              </button>
              <span className="inst__val">C{input.octave}</span>
              <button className="icon-btn icon-btn--sm" aria-label="Octave up" onClick={() => input.setOctave((o) => Math.min(7, o + 1))}>
                +
              </button>
            </span>
            {fine && (
              <span className={input.sustain ? 'inst__pedal inst__pedal--on' : 'inst__pedal'} aria-live="polite">
                {input.sustain ? 'Sustain on' : 'Hold Space to sustain'}
              </span>
            )}
          </>
        )}
        {surface === 'notes' && !input.keys && input.stringCount > 4 && fine && (
          <span className="inst__ctl">
            Your keyboard plays the
            <span className="inst__val">{topNames.join(' ')}</span>
            strings
            <button className="btn btn--ghost btn--sm" onClick={() => input.setTopString((t) => Math.max(3, t - 1))}>
              Lower
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => input.setTopString((t) => Math.min(input.stringCount - 1, t + 1))}>
              Higher
            </button>
          </span>
        )}
        {surface === 'chords' && (
          <label className="field field--inline">
            <span className="field__label">Key</span>
            <select className="select select--sm" value={input.padKey} onChange={(e) => input.setPadKey(Number(e.target.value))}>
              {[0, 7, 2, 9, 4, 11, 5, 10, 3, 8].map((k) => (
                <option key={k} value={k}>
                  {['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][k]} major
                </option>
              ))}
            </select>
          </label>
        )}
        {fine && (
          <button
            className="link inst__midi"
            onClick={async () => {
              toast(await input.connectMidi());
            }}
          >
            {input.midiOn ? 'MIDI keyboard on' : 'Use a MIDI keyboard'}
          </button>
        )}
      </div>

      {!compact && typing}
      {/* Under a stage (a piece to learn) the stage's own legend says what to press. */}
      {how && !stage && <p className="inst__how">{how}</p>}

      {surface === 'chords' && (
        <div className="pg__pads" role="group" aria-label="Chord pads">
          {input.pads.map((p) => (
            <button
              key={p.code}
              className="pg__pad"
              aria-label={degrees ? `${p.symbol}, chord ${p.numeral}` : p.symbol}
              onPointerDown={(e) => {
                e.preventDefault();
                input.playPad(p.code, e.shiftKey);
              }}
              onPointerUp={() => input.stopPad(p.code)}
              onPointerLeave={() => input.stopPad(p.code)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                  e.preventDefault();
                  input.playPad(p.code, e.shiftKey);
                }
              }}
              onKeyUp={(e) => (e.key === 'Enter' || e.key === ' ') && input.stopPad(p.code)}
            >
              <span className="pg__padname">{p.symbol}</span>
              {degrees && <span className="pg__padnum">{p.numeral}</span>}
              {fine && <kbd>{keyCap(p.code)}</kbd>}
            </button>
          ))}
        </div>
      )}

      <div ref={wrap} className={`inst__surface${input.keys ? ' inst__surface--keys' : ''}`}>
        {input.keys ? (
          <div className="inst__keys">
            {stage}
            <Keyboard
              lo={lo}
              hi={hi}
              keyWidth={kw}
              height={compact ? 110 : w < 520 ? 150 : 180}
              lit={allLit}
              accidentals={accidentals}
              label={`${inst?.name ?? 'Piano'} to play`}
              keyCaps={fine && surface === 'notes' ? input.keyCaps : undefined}
              onPress={(m) => input.press(m)}
              onRelease={(m) => input.release(m)}
            />
          </div>
        ) : (
          <>
            {stage}
            <PlayNeck
              instrument={instrument}
              tuning={tuning}
              frets={nFrets}
              accidentals={accidentals}
              lit={allNeck}
              labels={neckLabels}
              keyCaps={fine && surface === 'notes' ? input.neckCaps : undefined}
              noteNames={surface === 'notes'}
              cellWidth={cell}
              rowHeight={compact ? 34 : w < 520 ? 40 : 44}
              onPress={(m, s, f) => input.press(m, { string: s, fret: f })}
              onRelease={(m, s, f) => input.release(m, { string: s, fret: f })}
            />
          </>
        )}
      </div>
      {compact && typingText && (
        <details className="inst__help">
          <summary>Play from your computer keyboard</summary>
          {typing}
        </details>
      )}
    </div>
  );
}
