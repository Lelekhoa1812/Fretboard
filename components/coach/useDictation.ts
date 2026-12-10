'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/* Minimal typing for the Web Speech API, which TypeScript's DOM lib omits. */
interface SpeechResultList {
  length: number;
  [i: number]: { isFinal: boolean; 0: { transcript: string } };
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recogniser(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as (new () => SpeechRecognitionLike) | null;
}

/**
 * Dictation for the coach composer. The words go to the coach as an ordinary
 * message; nothing here interprets them as commands.
 */
export function useDictation({ onText, onFinal }: { onText: (t: string) => void; onFinal: (t: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const finalText = useRef('');
  const cbs = useRef({ onText, onFinal });
  cbs.current = { onText, onFinal };

  useEffect(() => setSupported(!!recogniser()), []);

  const stop = useCallback(() => rec.current?.stop(), []);

  const start = useCallback(() => {
    const R = recogniser();
    if (!R) return;
    setError(null);
    finalText.current = '';
    const r = new R();
    r.lang = navigator.language || 'en-AU';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText.current += res[0].transcript;
        else interim += res[0].transcript;
      }
      cbs.current.onText((finalText.current + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed')
        setError('Microphone access is blocked for this site. Allow it in your browser settings to dictate.');
      else if (e.error === 'no-speech') setError('Nothing was heard. Try again a little closer to the microphone.');
      else if (e.error !== 'aborted') setError('Dictation stopped unexpectedly. You can type your question instead.');
    };
    r.onend = () => {
      setListening(false);
      const t = finalText.current.trim();
      if (t) cbs.current.onFinal(t);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      setError('Dictation could not start. You can type your question instead.');
    }
  }, []);

  useEffect(() => () => rec.current?.abort(), []);

  return { supported, listening, error, start, stop };
}
