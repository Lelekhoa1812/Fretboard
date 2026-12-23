'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeAudio, now, outputDelay } from '@/lib/audio/synth';
import { takeGain, takeOffset } from '@/lib/audio/take';
import { openMic } from '@/lib/device';

export interface Take {
  buffer: AudioBuffer;
  offset: number;
  gain: number;
}

export const canRecord = () => typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;

/**
 * Records one take. It lives in memory only and is gone when the piece is left: nothing is saved
 * or sent anywhere.
 */
export function useTake() {
  const [take, setTake] = useState<Take | null>(null);
  const [recording, setRecording] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<{ rec: MediaRecorder; stream: MediaStream; from: number; music: number | null; keep: boolean } | null>(null);
  // Counts recordings asked for and dropped, so one that is no longer wanted never starts or lands.
  const turn = useRef(0);

  const close = (c: NonNullable<typeof current.current>) => {
    c.stream.getTracks().forEach((t) => t.stop());
  };

  /** Stops the recording in hand and keeps it. */
  const finish = useCallback(() => {
    const c = current.current;
    if (!c) return;
    current.current = null;
    setRecording(false);
    // Stopped during the count-in, there is nothing to compare and nothing has gone wrong.
    if (c.music !== null && now() < c.music) c.keep = false;
    if (c.rec.state !== 'inactive') c.rec.stop();
  }, []);

  /** Stops the recording in hand and throws it away; a finished take is kept. */
  const abort = useCallback(() => {
    turn.current++;
    if (current.current) current.current.keep = false;
    finish();
  }, [finish]);

  const discard = useCallback(() => {
    abort();
    setTake(null);
    setFailed(false);
  }, [abort]);

  /** Starts recording. False if no microphone would open. */
  const begin = useCallback(async (): Promise<boolean> => {
    abort();
    setTake(null);
    setFailed(false);
    const mine = turn.current;
    let stream: MediaStream | null = null;
    try {
      stream = await openMic({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
      if (mine !== turn.current) throw new Error('dropped');
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const c = { rec, stream, from: 0, music: null as number | null, keep: true };
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = async () => {
        close(c);
        if (!c.keep || c.music === null) return;
        try {
          const buffer = await decodeAudio(await new Blob(chunks).arrayBuffer());
          if (mine !== turn.current) return;
          const offset = takeOffset(c.from, c.music, outputDelay());
          // A take that ends before the music does is said to have failed, not quietly dropped.
          if (offset >= buffer.duration) setFailed(true);
          else setTake({ buffer, offset, gain: takeGain(buffer.getChannelData(0)) });
        } catch {
          if (mine === turn.current) setFailed(true);
        }
      };
      // Some browsers only report the start once sound arrives, so it is not waited on for long.
      await new Promise<void>((started) => {
        let waiting = true;
        const done = () => {
          waiting = false;
          started();
        };
        const t = setTimeout(done, 400);
        rec.onstart = () => {
          clearTimeout(t);
          // A report that comes after the wait is not when the recording began.
          if (!waiting) return;
          c.from = now();
          done();
        };
        rec.start();
        c.from = now();
      });
      if (mine !== turn.current) {
        c.keep = false;
        rec.stop();
        return false;
      }
      current.current = c;
      setRecording(true);
      return true;
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (mine === turn.current) setFailed(true);
      return false;
    }
  }, [abort]);

  /** Says when, on the audio clock, the first beat sounds. */
  const musicStarts = useCallback((at: number) => {
    if (current.current) current.current.music = at;
  }, []);

  useEffect(() => abort, [abort]);

  return { take, recording, failed, begin, musicStarts, finish, abort, discard };
}
