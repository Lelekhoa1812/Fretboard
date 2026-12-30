'use client';

import { useShell } from '../shell';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PitchTracker } from '@/lib/audio/tracker';
import { chroma, detectPitch, LISTEN_QUALITIES, matchChord, nearestNote, smoothChroma } from '@/lib/audio/detect';
import { chordOnPc, getQuality } from '@/lib/theory/chords';
import { INSTRUMENT_BY_ID, openTuning, splitTuning } from '@/lib/theory/instruments';
import { inFifths, referencePair, tuneOrder, tuneStart, tuneStep, tuneTargets, type TuneProgress } from '@/lib/audio/tuner';
import { TuningSelect } from '../TuningFields';
import { noteName, StringDial, StringRow } from './StringTuner';
import { StrumCheck, type StrumPhase } from './StrumCheck';
import { checkStrum, STRUM_SAMPLES } from '@/lib/audio/strum';
import { CoachCard, Headstock, StringWave } from './TunerArt';
import { coachStart, coachStep, stringLabels, type CoachMemory, type Heard as Signal } from '@/lib/audio/tunecoach';
import { drone, loadVoice, playNote, voiceReady } from '@/lib/audio/synth';
import { addReading, intonation, intonationText, segments, TRACE_MS, type Reading } from '@/lib/audio/trace';
import { useKeepAwake } from '@/lib/device';
import { midiToHz, noteFromPc, noteLabel, parseInterval } from '@/lib/theory/notes';
import { logEvent, markActive } from '@/lib/progress/store';
import { IconMic, IconStop } from '../icons';
import { NumberField } from '../Metronome';
import { A4_RANGE, useWorkbench } from '../state';
import { openMic } from '@/lib/device';

type Mode = 'tuner' | 'chords';
type MicState = 'off' | 'asking' | 'on' | 'denied' | 'unsupported' | 'error';

interface Heard {
  symbol: string;
  label: string;
  rootPc: number;
  quality: string;
  confidence: number;
  alternatives: string[];
}

const QUALITIES = LISTEN_QUALITIES.map((id) => getQuality(id)!);
const semis = (t: string) => parseInterval(t).semitones;

/** How to give the chord listener something to name, for the instrument in hand. */
export function chordsIntro(family: string | undefined, instrument: string): string {
  if (family === 'keyboard') return 'Play a chord and hold it. Fretboard names it and can show it on the keys for you.';
  if (family === 'bowed')
    return 'Bow two strings together and hold them. Fretboard names a chord those notes belong to; two notes can belong to more than one chord, so take the name as a hint.';
  if (/^bass/.test(instrument))
    return 'Play two or three strings together and let them ring. Fretboard names the chord they make; two notes can belong to more than one chord, so take the name as a hint.';
  return 'Strum a chord and let it ring. Fretboard names it and can put it on the neck for you.';
}

export function ListenPanel({ onHeard, visible = true, tunerAsk = 0 }: { onHeard: (summary: string | undefined) => void; visible?: boolean; tunerAsk?: number }) {
  const { revealNeck } = useShell();
  const { state, dispatch } = useWorkbench();
  const [mode, setMode] = useState<Mode>('tuner');
  const [mic, setMic] = useState<MicState>('off');
  const [pitch, setPitch] = useState<{ midi: number; cents: number; hz: number } | null>(null);
  const [heard, setHeard] = useState<Heard | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  // What the last few seconds sounded like, for players who have no frets to hold them in tune.
  const [trace, setTrace] = useState<{ at: number; readings: Reading[] }>({ at: 0, readings: [] });
  const [level, setLevel] = useState(0);
  // A reference note playing from a tapped string; the detector ignores the room while it sounds.
  const [sounding, setSounding] = useState<number | null>(null);
  const refNote = useRef<{ cancel: () => void } | null>(null);
  const refTimer = useRef(0);
  const refUntil = useRef(0);
  const refSeq = useRef(0); // the latest tap: a note still loading for an earlier tap is dropped

  // The string-by-string tuner. An instrument is tuned with its capo off.
  const tuning = openTuning(state.instrument, state.tuning);
  const inst = INSTRUMENT_BY_ID.get(state.instrument as never);
  const strung = !!inst && inst.family !== 'keyboard';
  const bowed = inst?.family === 'bowed';
  // Auto-detect until the player picks a string.
  const [guided, setGuided] = useState(false);
  const [chime, setChime] = useState(true);
  const chimeRef = useRef(chime);
  chimeRef.current = chime;
  const [pure, setPure] = useState(true);
  const targets = tuneTargets(tuning.strings, state.a4, bowed && pure);
  const order = tuneOrder(tuning.strings, bowed);
  // Progress belongs to one set of targets. Another instrument, tuning or reference pitch moves
  // them, and progress kept for the old ones is never read: its string may not even exist.
  const tuneKey = `${state.instrument}:${tuning.strings.join('-')}:${state.a4}:${bowed && pure}`;
  const names = stringLabels(tuning.strings, (pc) => noteLabel(noteFromPc(pc, state.accidentals)));
  const fresh = (key: string, byString: boolean, inOrder: number[]) => ({ key, tune: tuneStart(inOrder, byString), coach: coachStart() });
  const [kept, setKept] = useState<{ key: string; tune: TuneProgress; coach: CoachMemory }>(() => fresh(tuneKey, guided, order));
  const { tune, coach } = kept.key === tuneKey ? kept : fresh(tuneKey, guided, order);
  const family: 'fretted' | 'bowed' = bowed ? 'bowed' : 'fretted';
  const tuneRef = useRef({ strung, targets, order, guided, names, family, key: tuneKey });
  tuneRef.current = { strung, targets, order, guided, names, family, key: tuneKey };
  /** Changes the progress; with something heard, the coach has its say on the result. */
  const setTune = useCallback((change: (was: TuneProgress) => TuneProgress, signal?: { t: number; heard: Signal }) => {
    const now = tuneRef.current;
    setKept((was) => {
      const base = was.key === now.key ? was : { key: now.key, tune: tuneStart(now.order, now.guided), coach: coachStart() };
      const next = change(base.tune);
      if (signal) return { key: now.key, tune: next, coach: coachStep(base.coach, { ...signal, progress: next, names: now.names, family: now.family, order: now.order }) };
      return next === was.tune && was.key === now.key ? was : { ...base, tune: next };
    });
  }, []);
  // What the coach has to say about silence, faint sound or a note, as of the last analysis.
  const [signal, setSignal] = useState<Signal>('silent');
  // The strum check, when one is open. It belongs to the strings it was asked about.
  const [strumFor, setStrumFor] = useState<{ key: string; phase: StrumPhase } | null>(null);
  const strum = strumFor?.key === tuneKey ? strumFor.phase : null;
  /** What the microphone loop is waiting for, with the loudness a moment ago and when to read. */
  const strumRef = useRef<{ key: string; phase: 'waiting' | 'ringing'; level: number | null; until: number } | null>(null);
  const liveRef = useRef<HTMLDivElement>(null);
  // Once listening, and at each step of a strum check, the live view moves to the top, so a phone
  // shows it whole while both hands are on the instrument.
  useEffect(() => {
    if (mic !== 'on' || modeRef.current !== 'tuner' || !tuneRef.current.strung) return;
    const live = liveRef.current;
    // Only the panel moves: scrollIntoView would drag the rest of the page with it.
    let box = live?.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (!live || !box) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.scrollBy({ top: live.getBoundingClientRect().top - box.getBoundingClientRect().top, behavior: calm ? 'auto' : 'smooth' });
  }, [mic, strum?.at]);
  const trackerRef = useRef<PitchTracker | null>(null);
  const restart = useCallback((byString: boolean) => {
    trackerRef.current?.reset();
    const now = tuneRef.current;
    setKept({ key: now.key, tune: tuneStart(now.order, byString), coach: coachStart() });
  }, []);
  // Each string ticked off counts towards the tuning milestone.
  const logged = useRef<number[]>([]);
  useEffect(() => {
    const ticked = tune.done.filter((i) => !logged.current.includes(i));
    for (const i of ticked) logEvent({ type: 'tuned', note: noteLabel(noteFromPc(tuneRef.current.targets[i].midi % 12, prefRef.current)) });
    logged.current = tune.done;
    if (ticked.length && chimeRef.current) {
      // Two short notes, high above any string, and the microphone looks away while they sound.
      refUntil.current = performance.now() + 900;
      playNote(84, { voice: 'pluck', duration: 0.25, gain: 0.3 });
      window.setTimeout(() => playNote(91, { voice: 'pluck', duration: 0.35, gain: 0.3 }), 120);
      navigator.vibrate?.(60);
    }
  }, [tune.done]);
  useEffect(() => {
    if (tunerAsk) setMode('tuner');
  }, [tunerAsk]);

  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const prefRef = useRef(state.accidentals);
  prefRef.current = state.accidentals;
  const a4Ref = useRef(state.a4);
  a4Ref.current = state.a4;
  // The detector's floor sits just under the instrument's lowest open string. A 5-string
  // bass goes down to about 31 Hz, below the 35 Hz default, and a note under the floor reads wrong.
  const minHzRef = useRef(35);
  minHzRef.current = Math.min(35, midiToHz(Math.min(...openTuning(state.instrument, state.tuning).strings)) * 0.8);

  /** Counts starts and stops: permission given after Stop or after leaving opens nothing. */
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close();
    ctxRef.current = null;
    setMic((m) => (m === 'on' || m === 'asking' ? 'off' : m));
    setPitch(null);
    setLevel(0);
    setTrace({ at: 0, readings: [] });
    // The ticks stay; the last reading does not, or the next start would open on a stale needle.
    setSignal('silent');
    strumRef.current = null;
    setStrumFor(null);
    setKept((was) => ({ ...was, coach: coachStart(), tune: { ...was.tune, reading: null, hold: null, ringing: null } }));
  }, []);

  useEffect(() => stop, [stop]);

  // The screen stays on while listening: both hands are on the instrument, not the phone.
  useEffect(() => {
    if (mic !== 'on') return;
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const take = () =>
      void navigator.wakeLock
        ?.request('screen')
        .then((l) => {
          if (gone) void l.release();
          else lock = l;
        })
        .catch(() => {});
    // The browser drops the lock when the tab is hidden.
    const back = () => document.visibilityState === 'visible' && take();
    take();
    document.addEventListener('visibilitychange', back);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', back);
      void lock?.release();
    };
  }, [mic]);

  // Out of sight the microphone is off: nothing listens without the panel that says so.
  useEffect(() => {
    if (!visible) stop();
  }, [visible, stop]);
  useEffect(
    () => () => {
      refNote.current?.cancel();
      clearTimeout(refTimer.current);
    },
    [],
  );

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setMic('unsupported');
      return;
    }
    setMic('asking');
    const mine = ++turn.current;
    let stream: MediaStream;
    try {
      stream = await openMic({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      if (mine !== turn.current) return;
      setMic((e as DOMException)?.name === 'NotAllowedError' ? 'denied' : 'error');
      return;
    }
    if (mine !== turn.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 16384;
    analyser.smoothingTimeConstant = 0;
    src.connect(analyser);
    // The strum check reads a longer stretch than one analyser holds: a second one, fed late by
    // exactly its own length, holds the half before.
    const recent = ctx.createAnalyser();
    const earlier = ctx.createAnalyser();
    recent.fftSize = earlier.fftSize = STRUM_SAMPLES / 2;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = STRUM_SAMPLES / 2 / ctx.sampleRate;
    src.connect(recent);
    src.connect(delay).connect(earlier);
    ctxRef.current = ctx;
    streamRef.current = stream;
    setMic('on');

    const buf = new Float32Array(analyser.fftSize);
    let smoothed: number[] | null = null;
    const tracker = new PitchTracker();
    trackerRef.current = tracker;
    let lastFrame = 0;
    let stable: { symbol: string; since: number; logged: boolean } | null = null;
    let inTune: { midi: number; since: number; logged: boolean } | null = null;

    const loop = (t: number) => {
      rafRef.current = requestAnimationFrame(loop);
      if (t - lastFrame < 90) return; // ~11 analyses a second is plenty
      lastFrame = t;
      analyser.getFloatTimeDomainData(buf);
      let rms = 0;
      for (let i = buf.length - 4096; i < buf.length; i++) rms += buf[i] * buf[i];
      rms = Math.sqrt(rms / 4096);
      setLevel(Math.min(1, rms * 8));
      if (rms > 0.02) markActive(); // playing counts as practice

      if (modeRef.current === 'tuner') {
        if (performance.now() < refUntil.current) return; // the app's own reference note, not the string
        const waiting = strumRef.current;
        if (waiting && waiting.key === tuneRef.current.key) {
          const now = tuneRef.current;
          // A strum is a jump in loudness, even over strings still ringing. A second one starts the
          // listening again, so a string brushed beforehand does not spoil the reading.
          const length = (STRUM_SAMPLES / ctx.sampleRate) * 1000 + 150;
          const struck = waiting.level !== null && rms > 0.03 && rms > waiting.level * 1.6;
          waiting.level = rms;
          if (struck && (waiting.phase === 'waiting' || t > waiting.until - length + 250)) {
            waiting.phase = 'ringing';
            waiting.until = t + length;
            setStrumFor({ key: waiting.key, phase: { at: 'ringing' } });
          } else if (waiting.phase === 'ringing' && t >= waiting.until) {
            const frame = new Float32Array(STRUM_SAMPLES);
            earlier.getFloatTimeDomainData(frame.subarray(0, STRUM_SAMPLES / 2));
            recent.getFloatTimeDomainData(frame.subarray(STRUM_SAMPLES / 2));
            const checks = checkStrum(frame, ctx.sampleRate, now.targets.map((s) => s.hz));
            if (!checks) {
              Object.assign(waiting, { phase: 'waiting', level: null });
              setStrumFor({ key: waiting.key, phase: { at: 'waiting', missed: true } });
              return;
            }
            strumRef.current = null;
            setStrumFor({ key: waiting.key, phase: { at: 'done', checks } });
            // A string the strum caught out loses its tick.
            setTune((was) => ({ ...was, done: was.done.filter((i) => checks[i].state !== 'off'), reading: null, hold: null, ringing: null }));
          }
          return;
        }
        const r = detectPitch(buf.subarray(buf.length - 4096), ctx.sampleRate, { minHz: minHzRef.current });
        // The tracker waits out the sharp pluck attack and folds octave jumps back as the note decays.
        const hz = tracker.push(r && r.clarity >= 0.85 ? r.hz : null, rms, t);
        const sound = rms > 0.01 && !!r && r.clarity >= 0.85;
        const n = hz == null ? null : nearestNote(hz, a4Ref.current);
        setTrace((was) => ({ at: t, readings: addReading(was.readings, sound && n ? { t, midi: n.midi, cents: n.cents } : null, t) }));
        const now = tuneRef.current;
        if (now.strung) {
          // Only what is sounding now counts: the tracker keeps the last pitch through silence.
          const live = sound ? hz : null;
          const heard: Signal = live !== null ? 'clear' : rms < 0.006 || sound ? 'silent' : rms < 0.015 ? 'quiet' : 'unclear';
          setSignal(heard);
          setTune((was) => tuneStep(was, live, t, now.targets, now.order), { t, heard });
          return;
        }
        if (hz == null || !n) return;
        setPitch({ ...n, hz });
        if (Math.abs(n.cents) <= 5) {
          if (!inTune || inTune.midi !== n.midi) inTune = { midi: n.midi, since: t, logged: false };
          else if (!inTune.logged && t - inTune.since > 1000) {
            inTune.logged = true;
            logEvent({ type: 'tuned', note: noteLabel(noteFromPc(n.midi % 12, prefRef.current)) });
          }
        } else inTune = null;
        return;
      }

      const c = chroma(buf, ctx.sampleRate, undefined, undefined, a4Ref.current);
      if (!c) {
        smoothed = null;
        return;
      }
      smoothed = smoothChroma(smoothed, c, 0.45);
      const ranked = matchChord(smoothed, QUALITIES, semis);
      const best = ranked[0];
      const second = ranked.find((x) => x.rootPc !== best.rootPc || x.quality !== best.quality)!;
      const confidence = Math.max(0, Math.min(1, (best.score - 0.55) / 0.35 + (best.score - second.score) * 2));
      if (best.score < 0.62) return;
      const chord = chordOnPc(best.rootPc, getQuality(best.quality)!, prefRef.current);
      const alts = ranked
        .slice(1, 6)
        .filter((x) => best.score - x.score < 0.05)
        .slice(0, 2)
        .map((x) => chordOnPc(x.rootPc, getQuality(x.quality)!, prefRef.current).label);
      setHeard({ symbol: chord.symbol, label: chord.label, rootPc: best.rootPc, quality: best.quality, confidence, alternatives: alts });
      if (!stable || stable.symbol !== chord.symbol) stable = { symbol: chord.symbol, since: t, logged: false };
      else if (!stable.logged && t - stable.since > 900) {
        stable.logged = true;
        logEvent({ type: 'heard', chord: chord.symbol, confidence: Math.round(confidence * 100) / 100 });
        setHistory((h) => [chord.label, ...h.filter((x) => x !== chord.label)].slice(0, 8));
      }
    };
    rafRef.current = requestAnimationFrame(loop);
  }, []);

  // Let the coach know what was heard most recently.
  useEffect(() => {
    onHeard(heard ? `${heard.label} (confidence ${Math.round(heard.confidence * 100)}%)` : undefined);
  }, [heard, onHeard]);

  const REF_SECONDS = 3;
  const quiet = () => {
    refSeq.current++;
    refNote.current?.cancel();
    clearTimeout(refTimer.current);
    setSounding(null);
    refUntil.current = 0;
  };
  const playRef = (i: number) => {
    const again = sounding === i;
    quiet();
    if (again) return;
    const seq = refSeq.current;
    setSounding(i);
    const voice = inst?.voice ?? 'pluck';
    // A bowed string is checked against its neighbour, so the two sound together.
    const notes = (bowed ? referencePair(tuning.strings, i) : [i]).map((k) => targets[k].midi + targets[k].cents / 100);
    const go = () => {
      if (seq !== refSeq.current) return;
      const playing = notes.map((m) => playNote(m, { voice, duration: REF_SECONDS, gain: notes.length > 1 ? 0.55 : 0.8 }));
      refNote.current = { cancel: () => playing.forEach((p) => p.cancel()) };
      refUntil.current = performance.now() + REF_SECONDS * 1000 + 300;
      refTimer.current = window.setTimeout(() => setSounding(null), REF_SECONDS * 1000);
    };
    if (voiceReady(voice)) go();
    else void loadVoice(voice).then(go);
  };
  const pick = (i: number) => {
    trackerRef.current?.reset();
    // Tapping a string is choosing it by hand.
    setGuided(true);
    setTune((was) => ({ ...was, picked: i, reading: null, hold: null, ringing: null }));
    playRef(i);
  };
  const byString = (on: boolean) => {
    setGuided(on);
    trackerRef.current?.reset();
    setTune((was) => ({ ...tuneStart(order, on), done: was.done, picked: on ? (order.find((i) => !was.done.includes(i)) ?? order[0]) : null }));
  };
  const startStrum = () => {
    quiet();
    strumRef.current = { key: tuneKey, phase: 'waiting', level: null, until: 0 };
    setStrumFor({ key: tuneKey, phase: { at: 'waiting', missed: false } });
  };
  /** Leaves the strum check, with the coach starting over rather than repeating itself. */
  const closeStrum = () => {
    strumRef.current = null;
    setStrumFor(null);
    trackerRef.current?.reset();
    setKept((was) => ({ ...was, coach: coachStart(), tune: { ...was.tune, reading: null, hold: null, ringing: null } }));
  };
  const tuneFromStrum = (i: number) => {
    closeStrum();
    setGuided(true);
    setTune((was) => ({ ...was, picked: i, done: was.done.filter((d) => d !== i) }));
  };
  const strumOff = strum?.at === 'done' ? strum.checks.find((c) => c.state === 'off') : undefined;
  const current = tune.reading?.soundsLike ?? tune.reading?.index ?? tune.picked;
  // The string in hand: the one chosen, or in auto-detect the one last heard.
  const inHand = tune.picked ?? tune.reading?.index ?? null;
  const allDone = strung && tune.done.length === targets.length;
  const listening = mic === 'on';
  const playing = sounding !== null;
  const wave = playing ? sounding : inHand;
  const way = listening && !playing ? coach.tip.way : null;
  const cents = tune.reading && tune.reading.soundsLike === null ? Math.abs(tune.reading.cents) : null;
  const headstock = strung && (
    <Headstock
      family={family}
      labels={tuning.strings.map((m) => noteName(m, state.accidentals))}
      current={wave}
      done={tune.done}
      way={way}
      fine={cents !== null && cents <= 50}
      leftHanded={state.leftHanded}
      onPick={pick}
    />
  );

  return (
    <section className="listen" aria-label="Listen">
      <div className="panel-head">
        <h2 className="panel-title">Listen</h2>
        <div className="seg seg--quiet" role="tablist" aria-label="Listening mode">
          {(['tuner', 'chords'] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className="seg__item" onClick={() => setMode(m)}>
              {m === 'tuner' ? 'Tuner' : 'Chord finder'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'tuner' && strung && (
        <>
          <div className="tsetup">
            <TuningSelect className="field field--inline" />
            <div className="seg seg--quiet" role="radiogroup" aria-label="How to choose the string">
              {([false, true] as const).map((on) => (
                <button key={String(on)} role="radio" aria-checked={guided === on} className="seg__item" onClick={() => byString(on)}>
                  {on ? 'I’ll pick' : 'Auto-detect'}
                </button>
              ))}
            </div>
          </div>
          {splitTuning(state.tuning).capo > 0 && <p className="tsetup__note">Take the capo off to tune: these are the strings without it.</p>}
          <StringRow targets={targets} accidentals={state.accidentals} current={listening || guided ? current : null} sounding={sounding} done={tune.done} onPick={pick} />
          <div className="tprogress">
            <p aria-live="polite">
              {allDone ? 'All strings in tune.' : `${tune.done.length} of ${targets.length} strings in tune`}
            </p>
            {listening && !bowed && !strum && !allDone && (
              <button className="link" onClick={startStrum}>
                Strum check
              </button>
            )}
            {tune.done.length > 0 && (
              <button className="link" onClick={() => { quiet(); restart(guided); }}>
                Start again
              </button>
            )}
          </div>
        </>
      )}

      {mic !== 'on' ? (
        <div className="listen__start">
          <p className="listen__intro">
            {mode === 'tuner'
              ? strung
                ? `Use the microphone and ${bowed ? 'bow' : 'pluck'} a string: I will say which way to turn and how far. Or tap a string to hear ${bowed ? 'it with its neighbour' : 'its note'}.`
                : 'Play one note at a time. The tuner shows the nearest note and how far off it is.'
              : chordsIntro(inst?.family, state.instrument)}{' '}
            Audio stays on this device.
          </p>
          <button className="btn btn--primary" onClick={start} disabled={mic === 'asking'}>
            <IconMic width={16} height={16} /> {mic === 'asking' ? 'Waiting for permission…' : 'Use microphone'}
          </button>
          {mic === 'denied' && <p className="notice" role="alert">Microphone access was blocked. Allow it for this site in your browser settings, then try again.</p>}
          {mic === 'unsupported' && <p className="notice" role="alert">This browser cannot share a microphone with web pages.</p>}
          {mic === 'error' && <p className="notice" role="alert">No microphone could be opened. Check that one is connected and not in use by another app.</p>}
          {mode === 'tuner' && strung && (
            <>
              {playing && <StringWave ringing inTune={false} weight={1.5 + ((targets.length - 1 - sounding) * 2.5) / targets.length} level={0.3} />}
              {headstock}
            </>
          )}
        </div>
      ) : (
        <div className={`listen__live${mode === 'tuner' && strung ? ' listen__live--tune' : ''}`} ref={liveRef}>
          <div className="listen__bar">
            <IconMic width={16} height={16} aria-hidden />
            <div className="meter" aria-hidden>
              <span className="meter__bar" style={{ transform: `scaleX(${level})` }} />
            </div>
            <button className="btn btn--ghost btn--sm" onClick={stop}>
              <IconStop width={16} height={16} /> Stop listening
            </button>
          </div>
          {mode === 'tuner' ? (
            <>
              {strung && strum ? (
                <>
                  <StrumCheck phase={strum} names={names} onAgain={startStrum} onTune={tuneFromStrum} onClose={closeStrum} />
                  {/* Which peg to reach for, when something is out. */}
                  {strumOff && (
                    <Headstock
                      family={family}
                      labels={tuning.strings.map((m) => noteName(m, state.accidentals))}
                      current={strumOff.index}
                      done={strum.at === 'done' ? strum.checks.filter((c) => c.state === 'ok').map((c) => c.index) : []}
                      way={strumOff.cents! < 0 ? 'up' : 'down'}
                      fine={false}
                      leftHanded={state.leftHanded}
                      onPick={tuneFromStrum}
                    />
                  )}
                </>
              ) : strung ? (
                <>
                  <CoachCard tip={coach.tip} hold={tune.hold?.good ? tune.hold.since : null}>
                    {allDone && (
                      <>
                        {!bowed && <button className="btn btn--primary btn--sm" onClick={startStrum}>Strum check</button>}
                        <button className={`btn btn--sm ${bowed ? 'btn--primary' : 'btn--ghost'}`} onClick={stop}>Finish</button>
                        <button className="btn btn--ghost btn--sm" onClick={() => { quiet(); restart(guided); }}>Check again</button>
                      </>
                    )}
                  </CoachCard>
                  {wave !== null && (
                    <StringWave
                      ringing={playing || signal === 'clear'}
                      // A ticked string that now reads off is not drawn as fine.
                      inTune={!playing && tune.done.includes(wave) && !(tune.reading?.index === wave && tune.reading.state !== 'in')}
                      weight={1.5 + ((targets.length - 1 - wave) * 2.5) / targets.length}
                      level={level}
                    />
                  )}
                  <StringDial
                    targets={targets}
                    accidentals={state.accidentals}
                    picked={tune.picked}
                    reading={tune.reading}
                    live={signal === 'clear'}
                    sounding={playing}
                    onHear={playRef}
                  />
                  {headstock}
                </>
              ) : (
                <Tuner pitch={pitch} />
              )}
              {bowed && <PitchTrace at={trace.at} readings={trace.readings} />}
            </>
          ) : (
            <div className="heard" aria-live="polite">
              {heard ? (
                <>
                  <p className="heard__label">{heard.label}</p>
                  <p className="heard__meta">
                    {heard.confidence > 0.66 ? 'Clear read' : heard.confidence > 0.33 ? 'Probable' : 'Uncertain'}
                    {heard.alternatives.length > 0 && <> · could also be {heard.alternatives.join(' or ')}</>}
                  </p>
                  <button
                    className="btn btn--secondary btn--sm"
                    onClick={() => {
                      dispatch({ type: 'set', patch: { view: 'chords', rootPc: heard.rootPc, chordQuality: heard.quality, voicingId: null, caption: `Heard: ${heard.label}`, range: null, coachNotes: null } });
                      revealNeck();
                    }}
                  >
                    Show on fretboard
                  </button>
                </>
              ) : (
                <p className="heard__wait">Strum and let it ring…</p>
              )}
              {history.length > 0 && (
                <div className="heard__history">
                  <h3 className="section-h">Recently heard</h3>
                  <ol>
                    {history.map((h) => (
                      <li key={h}>{h}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {mode === 'tuner' && strung && (
        <div className="toptions">
          {bowed && inFifths(tuning.strings) && (
            <label className="field--check">
              <input type="checkbox" checked={pure} onChange={(e) => setPure(e.target.checked)} />
              <span>
                Pure fifths from A
                <span className="field__hint">How string players tune: A first, then each string against its neighbour. Turn off to match a piano.</span>
              </span>
            </label>
          )}
          <label className="field--check">
            <input type="checkbox" checked={chime} onChange={(e) => setChime(e.target.checked)} />
            <span>
              Chime when a string is in tune
              <span className="field__hint">Phones that can will also buzz.</span>
            </span>
          </label>
        </div>
      )}

      {mode === 'tuner' && (
        <div className="a4">
          <NumberField label="A4 (Hz)" value={state.a4} min={A4_RANGE[0]} max={A4_RANGE[1]} onChange={(n) => dispatch({ type: 'set', patch: { a4: Math.round(n) } })} />
          {state.a4 === 440 ? (
            <p className="a4__note">Standard pitch. Change it to match an orchestra or a recording; every sound in the app follows.</p>
          ) : (
            <button className="link" onClick={() => dispatch({ type: 'set', patch: { a4: 440 } })}>Back to 440</button>
          )}
        </div>
      )}

      {mode === 'tuner' && bowed && <Drone strings={tuning.strings} visible={visible} />}
    </section>
  );
}

/** The last ten seconds against the note: above the line is sharp, below is flat. */
function PitchTrace({ at, readings }: { at: number; readings: Reading[] }) {
  const { state } = useWorkbench();
  const x = (t: number) => 300 - ((at - t) / TRACE_MS) * 300;
  const y = (cents: number) => 40 - (Math.max(-50, Math.min(50, cents)) / 50) * 38;
  return (
    <figure className="trace">
      <svg viewBox="0 0 300 80" preserveAspectRatio="none" role="img" aria-label="Your pitch over the last ten seconds, sharp above the middle line and flat below it">
        <rect className="trace__ok" x="0" y={y(5)} width="300" height={y(-5) - y(5)} />
        <line className="trace__mid" x1="0" y1="40" x2="300" y2="40" />
        {segments(readings).map((s) => (
          <polyline key={s[0].t} className="trace__line" points={(s.length > 1 ? s : [s[0], { ...s[0], t: s[0].t + 60 }]).map((r) => `${x(r.t).toFixed(1)},${y(r.cents).toFixed(1)}`).join(' ')} />
        ))}
      </svg>
      <figcaption>
        {intonationText(intonation(readings))} Measured against equal temperament at A4 = {state.a4} Hz; a third tuned pure to a drone sits a little off the line.
      </figcaption>
    </figure>
  );
}

const NOTE_CHOICES = Array.from({ length: 12 }, (_, i) => i);

/** A held note to play against, the way string players train their ear. */
function Drone({ strings, visible }: { strings: number[]; visible: boolean }) {
  const { state } = useWorkbench();
  const [root, setRoot] = useState(9); // A, the note the strings are tuned from
  const [fifth, setFifth] = useState(false);
  const [on, setOn] = useState(false);
  useKeepAwake(on);
  // In reach of a phone's speaker: the first such note at or above the instrument's lowest, never under C3.
  const floor = Math.max(48, Math.min(...strings));
  const midi = floor + ((((root - floor) % 12) + 12) % 12);
  useEffect(() => {
    if (!on) return;
    const held = drone(fifth ? [midi, midi + 7] : [midi]);
    return held.stop;
  }, [on, midi, fifth, state.a4]);
  useEffect(() => {
    if (!visible) setOn(false);
  }, [visible]);
  return (
    <div className="drone" role="group" aria-label="Drone">
      <button className="btn btn--secondary" aria-pressed={on} onClick={() => setOn((v) => !v)}>
        {on ? 'Stop drone' : 'Start drone'}
      </button>
      <label className="field field--inline">
        <span className="field__label">Note</span>
        <select className="select select--sm" value={root} onChange={(e) => setRoot(Number(e.target.value))}>
          {NOTE_CHOICES.map((p) => (
            <option key={p} value={p}>
              {noteLabel(noteFromPc(p, state.accidentals))}
            </option>
          ))}
        </select>
      </label>
      <label className="field--check drone__fifth">
        <input type="checkbox" checked={fifth} onChange={(e) => setFifth(e.target.checked)} /> With fifth
      </label>
      {on && <p className="drone__hint">Wear headphones while the microphone is on, or it hears the drone instead of you.</p>}
    </div>
  );
}

/** For the piano: the nearest note and how far off it is. */
function Tuner({ pitch }: { pitch: { midi: number; cents: number; hz: number } | null }) {
  const { state } = useWorkbench();
  if (!pitch) return <p className="heard__wait">Play a single note…</p>;
  const name = noteLabel(noteFromPc(pitch.midi % 12, state.accidentals));
  const octave = Math.floor(pitch.midi / 12) - 1;
  const ok = Math.abs(pitch.cents) <= 5;
  const pos = Math.max(-50, Math.min(50, pitch.cents));
  return (
    <div className={`tuner ${ok ? 'tuner--ok' : ''}`} aria-live="polite">
      <p className="tuner__note">
        {name}
        <sub>{octave}</sub>
      </p>
      <div className="tuner__scale" role="meter" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={pitch.cents} aria-label="Cents from pitch">
        {[-50, -25, 0, 25, 50].map((c) => (
          <span key={c} className="tuner__tick" style={{ left: `${50 + c}%` }} />
        ))}
        <span className="tuner__needle" style={{ left: `${50 + pos}%` }} />
      </div>
      <p className="tuner__read">
        {ok ? 'In tune' : `${Math.abs(pitch.cents)} cents ${pitch.cents < 0 ? 'flat' : 'sharp'}`} · {pitch.hz.toFixed(1)} Hz
      </p>
    </div>
  );
}

