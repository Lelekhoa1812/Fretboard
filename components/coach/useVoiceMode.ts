'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BargeIn, DEFAULT_ENDPOINT, Endpointer, isBackchannel } from '@/lib/voice/endpoint';
import { speakable, takeSentences } from '@/lib/voice/speakable';
import { downsample, encodeWav, toBase64 } from '@/lib/voice/wav';
import { openMic } from '@/lib/device';

/*
 * Hands-free conversation with the coach: listen → send → speak the answer as
 * it streams → listen again. Speech recognition is the browser's own when it
 * has one (live words, no wait); otherwise the microphone is recorded, cut into
 * turns by a loudness endpointer and transcribed on the server. Answers are
 * read aloud with the browser's speech synthesis, sentence by sentence, so the
 * coach starts talking before the answer has finished arriving.
 */

export type VoicePhase = 'off' | 'listening' | 'hearing' | 'transcribing' | 'thinking' | 'speaking' | 'paused';

export interface VoiceAnswer {
  id: string;
  text: string;
  final: boolean;
  failed?: boolean;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart?: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recogniserClass(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/** Picks the most natural installed voice for the language: enhanced, premium and neural voices first. */
export function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const base = lang.split('-')[0].toLowerCase();
  const score = (v: SpeechSynthesisVoice) => {
    const l = v.lang.toLowerCase().replace('_', '-');
    let s = 0;
    if (l === lang.toLowerCase()) s += 40;
    else if (l.startsWith(base)) s += 25;
    else return -1;
    if (/natural|neural|premium|enhanced|siri/i.test(v.name)) s += 20;
    if (/google/i.test(v.name)) s += 12;
    if (v.localService) s += 3;
    if (v.default) s += 2;
    if (/compact|novelty|whisper|bells|bubbles|cellos|organ|zarvox|trinoids|bahh|boing|jester|superstar/i.test(v.name)) s -= 50;
    return s;
  };
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const s = score(v);
    if (s > bestScore) {
      best = v;
      bestScore = s;
    }
  }
  return best;
}

let cueCtx: AudioContext | null = null;
/** A soft two-note rise: "heard you", so the wait for the answer is not silent. */
function cue() {
  try {
    cueCtx ??= new AudioContext();
    const ctx = cueCtx;
    const now = ctx.currentTime;
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, now + i * 0.09);
      g.gain.linearRampToValueAtTime(0.06, now + i * 0.09 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(now + i * 0.09);
      o.stop(now + i * 0.09 + 0.18);
    });
  } catch {
    /* no audio output */
  }
}

export interface VoiceLatency {
  /** End of the user's speech to the question being sent. */
  sendMs: number;
  /** End of speech to the first word of the answer arriving. */
  firstTextMs: number | null;
  /** End of speech to the coach starting to talk: the gap the user hears. */
  firstAudioMs: number | null;
  path: 'browser' | 'server';
}

const RATE_KEY = 'fretboard.voice.rate.v1';
const BARGE_KEY = 'fretboard.voice.barge.v1';
// Recognition that hears nothing ends after ~8 s; after this many in a row the mic rests.
const MAX_SILENT_RESTARTS = 4;

export function useVoiceMode({
  onUtterance,
  onInterrupt,
  answer,
  lastAnswerId,
  strings,
}: {
  /** Open-string names from the lowest, so a fret pattern is read string by string. */
  strings?: string[];
  /** A finished spoken question. */
  onUtterance: (text: string) => void;
  /** The user spoke over the coach: stop the running answer. */
  onInterrupt: () => void;
  /** The newest assistant message, as it streams. */
  answer: VoiceAnswer | null;
  /** Id of the newest assistant message right now, so the next one can be told apart. */
  lastAnswerId: string | null;
}) {
  const [phase, setPhaseState] = useState<VoicePhase>('off');
  const [partial, setPartial] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  const [rate, setRateState] = useState(1);
  const [bargeIn, setBargeInState] = useState(true);
  const [lastLatency, setLastLatency] = useState<VoiceLatency | null>(null);

  // Callbacks read the ref, so a turn never acts on a stale phase.
  const phaseRef = useRef<VoicePhase>('off');
  const setPhase = useCallback((p: VoicePhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  const cbs = useRef({ onUtterance, onInterrupt });
  cbs.current = { onUtterance, onInterrupt };
  const settings = useRef({ rate, bargeIn });
  settings.current = { rate, bargeIn };

  const rec = useRef<SpeechRecognitionLike | null>(null);
  const useServer = useRef(false);
  const silentRestarts = useRef(0);
  const voice = useRef<SpeechSynthesisVoice | null>(null);
  const lang = useRef('en-AU');

  // Microphone graph: used for the level meter, barge-in and (fallback) recording.
  const mic = useRef<{ stream: MediaStream; ctx: AudioContext; node: AudioWorkletNode; src: MediaStreamAudioSourceNode } | null>(null);
  const endpointer = useRef(new Endpointer());
  const barge = useRef(new BargeIn());
  const preRoll = useRef<Float32Array[]>([]);
  const capture = useRef<Float32Array[] | null>(null);

  // The answer being spoken.
  const awaitingAfter = useRef<string | null>(null);
  const speakingId = useRef<string | null>(null);
  const spokenUpTo = useRef(0);
  const queued = useRef(0);
  const answerDone = useRef(false);
  const t = useRef({ speechEnd: 0, sent: 0, firstText: 0, firstAudio: 0, path: 'browser' as 'browser' | 'server' });

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window && (!!recogniserClass() || !!navigator.mediaDevices?.getUserMedia));
    lang.current = navigator.language || 'en-AU';
    try {
      const r = Number(localStorage.getItem(RATE_KEY));
      if (r >= 0.7 && r <= 1.4) setRateState(r);
      const b = localStorage.getItem(BARGE_KEY);
      // Phones route speech through the earpiece once the mic is open, so interrupting by voice is opt-in there.
      setBargeInState(b ? b === '1' : !matchMedia('(pointer: coarse)').matches);
    } catch {
      /* defaults */
    }
    const load = () => {
      voice.current = pickVoice(speechSynthesis.getVoices(), lang.current);
    };
    if ('speechSynthesis' in window) {
      load();
      speechSynthesis.addEventListener('voiceschanged', load);
      return () => speechSynthesis.removeEventListener('voiceschanged', load);
    }
  }, []);

  const setRate = useCallback((r: number) => {
    setRateState(r);
    try {
      localStorage.setItem(RATE_KEY, String(r));
    } catch {
      /* not saved */
    }
  }, []);
  const setBargeIn = useCallback((b: boolean) => {
    setBargeInState(b);
    // Turned on mid-conversation: the microphone meter is needed now.
    if (b && phaseRef.current !== 'off') ensureMicRef.current().catch(() => {});
    try {
      localStorage.setItem(BARGE_KEY, b ? '1' : '0');
    } catch {
      /* not saved */
    }
  }, []);

  /* ---------------- microphone ---------------- */

  const ensureMic = useCallback(async () => {
    if (mic.current) return mic.current;
    const stream = await openMic({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const ctx = new AudioContext();
    // ~32 ms frames: one RMS value and the raw samples per message.
    const code = `class F extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(${Math.round(0.032 * 48000)});this.n=0;this.size=Math.round(sampleRate*0.032)}
process(i){const c=i[0]&&i[0][0];if(!c)return true;for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n>=this.size){let s=0;for(let j=0;j<this.size;j++)s+=this.b[j]*this.b[j];this.port.postMessage({rms:Math.sqrt(s/this.size),pcm:this.b.slice(0,this.size)});this.n=0}}return true}}
registerProcessor('frames',F)`;
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'frames');
    src.connect(node);
    mic.current = { stream, ctx, node, src };
    node.port.onmessage = (e: MessageEvent<{ rms: number; pcm: Float32Array }>) => onFrameRef.current(e.data.rms, e.data.pcm);
    return mic.current;
  }, []);

  const ensureMicRef = useRef(ensureMic);
  ensureMicRef.current = ensureMic;

  const releaseMic = useCallback(() => {
    const m = mic.current;
    mic.current = null;
    if (!m) return;
    m.node.port.onmessage = null;
    m.src.disconnect();
    m.stream.getTracks().forEach((tr) => tr.stop());
    m.ctx.close().catch(() => {});
  }, []);

  /* ---------------- listening ---------------- */

  const startListening = useCallback(() => {
    if (phaseRef.current === 'off') return;
    setPartial('');
    setPhase('listening');
    endpointer.current.reset();
    if (useServer.current) {
      capture.current = null;
      ensureMic().catch(() => {
        setError('Microphone access is blocked for this site. Allow it in your browser settings to talk to the coach.');
        setPhase('paused');
      });
      return;
    }
    const R = recogniserClass();
    if (!R) {
      useServer.current = true;
      startListening();
      return;
    }
    const r = new R();
    r.lang = lang.current;
    r.interimResults = true;
    r.continuous = false;
    let finalText = '';
    let heardAny = false;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      heardAny = true;
      if (phaseRef.current === 'listening') setPhase('hearing');
      setPartial((finalText + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setError('Microphone access is blocked for this site. Allow it in your browser settings to talk to the coach.');
        setPhase('paused');
      } else if (e.error === 'network' || e.error === 'language-not-supported') {
        // The browser's recogniser is unreachable: record and transcribe on our server instead.
        useServer.current = true;
      }
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      if (phaseRef.current !== 'listening' && phaseRef.current !== 'hearing') return;
      const text = finalText.trim();
      if (text) {
        silentRestarts.current = 0;
        t.current = { speechEnd: performance.now(), sent: 0, firstText: 0, firstAudio: 0, path: 'browser' };
        deliver(text);
        return;
      }
      if (useServer.current) return startListening();
      silentRestarts.current = heardAny ? 0 : silentRestarts.current + 1;
      if (silentRestarts.current >= MAX_SILENT_RESTARTS) {
        setPhase('paused');
        return;
      }
      startListening();
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      useServer.current = true;
      startListening();
    }
    // deliver is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ensureMic, setPhase]);

  const deliver = useCallback(
    (text: string) => {
      cue();
      setPartial(text);
      setPhase('thinking');
      awaitingAfter.current = lastAnswerIdRef.current;
      speakingId.current = null;
      spokenUpTo.current = 0;
      answerDone.current = false;
      t.current.sent = performance.now();
      cbs.current.onUtterance(text);
    },
    [setPhase],
  );
  const lastAnswerIdRef = useRef(lastAnswerId);
  lastAnswerIdRef.current = lastAnswerId;

  /** Fallback path: a finished recorded turn goes to the server for transcription. */
  const transcribeTurn = useCallback(
    async (frames: Float32Array[], rate: number) => {
      setPhase('transcribing');
      const len = frames.reduce((n, f) => n + f.length, 0);
      const all = new Float32Array(len);
      let o = 0;
      for (const f of frames) {
        all.set(f, o);
        o += f.length;
      }
      const wav = encodeWav(downsample(all, rate));
      t.current = { speechEnd: performance.now(), sent: 0, firstText: 0, firstAudio: 0, path: 'server' };
      try {
        const res = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ audio: toBase64(wav), lang: lang.current }),
        });
        const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
        if (phaseRef.current !== 'transcribing') return;
        if (!res.ok) {
          setError(data.error ?? 'Speech recognition is unavailable right now. Type your question instead.');
          setPhase('paused');
          return;
        }
        const text = (data.text ?? '').trim();
        if (!text || isBackchannel(text)) return startListening();
        deliver(text);
      } catch {
        if (phaseRef.current === 'transcribing') {
          setError('Speech recognition is unavailable right now. Type your question instead.');
          setPhase('paused');
        }
      }
    },
    [deliver, setPhase, startListening],
  );

  /* ---------------- speaking ---------------- */

  const finishSpeakingIfDone = useCallback(() => {
    if (queued.current > 0 || !answerDone.current) return;
    if (phaseRef.current !== 'speaking' && phaseRef.current !== 'thinking') return;
    // A short gap so the recogniser does not catch the tail of the coach's own voice.
    setTimeout(() => {
      if (phaseRef.current === 'speaking' || phaseRef.current === 'thinking') startListening();
    }, 350);
  }, [startListening]);

  const say = useCallback(
    (text: string) => {
      const u = new SpeechSynthesisUtterance(text);
      if (voice.current) u.voice = voice.current;
      u.lang = voice.current?.lang ?? lang.current;
      u.rate = settings.current.rate;
      queued.current++;
      u.onstart = () => {
        if (!t.current.firstAudio && t.current.speechEnd) {
          t.current.firstAudio = performance.now();
          const lat: VoiceLatency = {
            sendMs: Math.round(t.current.sent - t.current.speechEnd),
            firstTextMs: t.current.firstText ? Math.round(t.current.firstText - t.current.speechEnd) : null,
            firstAudioMs: Math.round(t.current.firstAudio - t.current.speechEnd),
            path: t.current.path,
          };
          setLastLatency(lat);
          const w = window as unknown as { __voiceLatency?: VoiceLatency[] };
          (w.__voiceLatency ??= []).push(lat);
          if (w.__voiceLatency.length > 50) w.__voiceLatency.shift();
        }
        if (phaseRef.current === 'thinking') {
          setPhase('speaking');
          barge.current.speakingStarted();
        }
      };
      const done = () => {
        queued.current = Math.max(0, queued.current - 1);
        finishSpeakingIfDone();
      };
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
    },
    [finishSpeakingIfDone, setPhase],
  );

  // Speak each new complete sentence of the answer as it streams in.
  useEffect(() => {
    const p = phaseRef.current;
    if (!answer || (p !== 'thinking' && p !== 'speaking')) return;
    if (answer.id === awaitingAfter.current) return; // still the previous answer
    if (speakingId.current !== answer.id) {
      speakingId.current = answer.id;
      spokenUpTo.current = 0;
    }
    if (answer.text && !t.current.firstText) t.current.firstText = performance.now();
    const fresh = answer.text.slice(spokenUpTo.current);
    const { chunks, rest } = takeSentences(fresh, answer.final);
    spokenUpTo.current = answer.text.length - rest.length;
    for (const c of chunks) {
      const s = speakable(c, strings);
      if (s) say(s);
    }
    if (answer.final) {
      answerDone.current = true;
      if (answer.failed && queued.current === 0) say("Sorry, I couldn't answer that. Try asking again.");
      else if (!answer.text.trim() && queued.current === 0) say("It's on the fretboard.");
      finishSpeakingIfDone();
    }
  }, [answer, say, finishSpeakingIfDone]);

  const stopSpeaking = useCallback(() => {
    queued.current = 0;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);

  /** Cut the coach off and listen. */
  const interrupt = useCallback(() => {
    const p = phaseRef.current;
    if (p !== 'speaking' && p !== 'thinking') return;
    stopSpeaking();
    answerDone.current = true;
    cbs.current.onInterrupt();
    startListening();
  }, [startListening, stopSpeaking]);

  /* ---------------- per-frame mic logic ---------------- */

  const onFrameRef = useRef<(rms: number, pcm: Float32Array) => void>(() => {});
  onFrameRef.current = (rms: number, pcm: Float32Array) => {
    setLevel((l) => (Math.abs(l - rms) > 0.004 ? rms : l));
    const p = phaseRef.current;
    if (p === 'speaking' && settings.current.bargeIn) {
      const ev = barge.current.push(rms, endpointer.current.threshold());
      if (ev === 'duck') speechSynthesis.pause();
      else if (ev === 'clear') speechSynthesis.resume();
      else if (ev === 'confirm') {
        speechSynthesis.resume();
        interrupt();
      }
      return;
    }
    if (!useServer.current || (p !== 'listening' && p !== 'hearing')) return;
    // Fallback recorder: keep ~300 ms before speech so the first syllable is not clipped.
    preRoll.current.push(pcm);
    if (preRoll.current.length > 10) preRoll.current.shift();
    const ev = endpointer.current.push(rms);
    if (ev?.type === 'start') {
      capture.current = [...preRoll.current];
      setPhase('hearing');
      setPartial('');
    } else if (capture.current && !ev) {
      capture.current.push(pcm);
    } else if (ev?.type === 'drop') {
      capture.current = null;
      setPhase('listening');
    } else if (ev?.type === 'end' && capture.current) {
      const frames = capture.current;
      capture.current = null;
      void transcribeTurn(frames, mic.current?.ctx.sampleRate ?? 48000);
    }
  };

  /* ---------------- lifecycle ---------------- */

  const start = useCallback(async () => {
    setError(null);
    silentRestarts.current = 0;
    useServer.current = !recogniserClass();
    phaseRef.current = 'listening';
    // A user gesture unlocks speech on Safari; an empty utterance is enough.
    try {
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    } catch {
      /* no speech synthesis */
    }
    if (useServer.current || settings.current.bargeIn) {
      try {
        await ensureMic();
      } catch {
        if (useServer.current) {
          setError('Microphone access is blocked for this site. Allow it in your browser settings to talk to the coach.');
          setPhase('paused');
          return;
        }
        // Barge-in by voice is unavailable; the Stop button still interrupts.
      }
    }
    startListening();
  }, [ensureMic, setPhase, startListening]);

  const end = useCallback(() => {
    phaseRef.current = 'off';
    setPhase('off');
    rec.current?.abort();
    rec.current = null;
    stopSpeaking();
    releaseMic();
    setPartial('');
    setLevel(0);
  }, [releaseMic, setPhase, stopSpeaking]);

  /** Wake from a rest, or skip waiting and listen now. */
  const resume = useCallback(() => {
    setError(null);
    silentRestarts.current = 0;
    if (phaseRef.current === 'speaking' || phaseRef.current === 'thinking') return interrupt();
    rec.current?.abort();
    startListening();
  }, [interrupt, startListening]);

  /** Finish the turn now instead of waiting for the silence to be detected. */
  const sendNow = useCallback(() => {
    if (rec.current) rec.current.stop();
    else if (useServer.current && capture.current?.length) {
      const frames = capture.current;
      capture.current = null;
      void transcribeTurn(frames, mic.current?.ctx.sampleRate ?? 48000);
    }
  }, [transcribeTurn]);

  useEffect(() => () => end(), [end]);

  // Hidden tab: stop listening so the mic is not held in the background.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && phaseRef.current !== 'off' && phaseRef.current !== 'speaking' && phaseRef.current !== 'thinking') {
        rec.current?.abort();
        setPhase('paused');
      }
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, [setPhase]);

  return {
    supported,
    phase,
    active: phase !== 'off',
    partial,
    level,
    error,
    rate,
    setRate,
    bargeIn,
    setBargeIn,
    lastLatency,
    serverPath: useServer.current,
    endpointFrameMs: DEFAULT_ENDPOINT.frameMs,
    start,
    end,
    resume,
    interrupt,
    sendNow,
  };
}
