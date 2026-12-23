'use client';

import { useEffect, useRef, useState } from 'react';
import { clock, moveLoop, type Loop } from '@/lib/audio/loop';
import { playSession, useKeepAwake } from '@/lib/device';
import { markActive } from '@/lib/progress/store';

const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1];

/**
 * Slow down and loop a recording of the learner's own. The browser's own player does the work, so
 * the pitch is kept; the file stays on the device and is gone when this screen is left.
 */
export function AudioLoop() {
  const audio = useRef<HTMLAudioElement>(null);
  const root = useRef<HTMLElement>(null);
  const [file, setFile] = useState<{ name: string; url: string } | null>(null);
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [on, setOn] = useState(false);
  const [loop, setLoop] = useState<Loop>({ from: 0, to: 0 });
  const [failed, setFailed] = useState(false);
  useKeepAwake(playing);

  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);
  // Loading a file puts the speed back to the default one, so that is set too.
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    a.preservesPitch = true;
    a.defaultPlaybackRate = speed;
    a.playbackRate = speed;
  }, [speed, file]);
  // Out of sight (another tab of the app) it stops, as there would be no button to stop it with.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e.contentRect.width) audio.current?.pause();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // The player's own time updates are a quarter of a second apart, too coarse to turn a loop on.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const a = audio.current!;
      if (on && (a.currentTime >= loop.to - 0.03 || a.currentTime < loop.from - 0.5)) a.currentTime = loop.from;
      setAt(a.currentTime);
      markActive();
    }, 30);
    return () => clearInterval(timer);
  }, [playing, on, loop]);

  const open = (f: File) => {
    setFailed(false);
    setDuration(0);
    setAt(0);
    setOn(false);
    setPlaying(false);
    setFile({ name: f.name, url: URL.createObjectURL(f) });
  };
  const known = (a: HTMLAudioElement) => {
    // A browser's own recordings do not say how long they are until the end has been looked for.
    if (!Number.isFinite(a.duration)) {
      a.currentTime = 1e7;
      return;
    }
    if (duration) return;
    setDuration(a.duration);
    setLoop({ from: 0, to: a.duration });
    a.currentTime = 0;
  };
  const seek = (t: number) => {
    const a = audio.current!;
    a.currentTime = t;
    setAt(t);
  };
  const toggle = () => {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    playSession();
    if (on && (a.currentTime < loop.from || a.currentTime >= loop.to - 0.05)) a.currentTime = loop.from;
    a.play().catch(() => setFailed(true));
  };
  const mark = (end: 'from' | 'to') => {
    setLoop((l) => moveLoop(l, end, audio.current!.currentTime, duration));
    setOn(true);
  };

  return (
    <section className="learn__sec aloop" aria-labelledby="aloop-h" ref={root}>
      <h3 id="aloop-h" className="learn__h">Your own recording</h3>
      <p className="learn__note">Slow down a song or a lesson recording without changing its pitch, and loop the hard part. The file stays on this device and is forgotten when you leave this screen.</p>
      <label className="btn btn--secondary btn--sm aloop__file">
        {file ? 'Choose another file' : 'Choose an audio file'}
        <input
          type="file"
          accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) open(f);
            e.target.value = '';
          }}
        />
      </label>
      {file && (
        <audio
          ref={audio}
          src={file.url}
          preload="auto"
          onLoadedMetadata={(e) => known(e.currentTarget)}
          onDurationChange={(e) => known(e.currentTarget)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={(e) => {
            if (!on) return;
            e.currentTarget.currentTime = loop.from;
            void e.currentTarget.play();
          }}
          onError={() => setFailed(true)}
        />
      )}
      {failed && <p className="notice" role="alert">This file could not be played. Try an MP3, M4A or WAV file.</p>}
      {file && !failed && duration > 0 && (
        <>
          <p className="aloop__name">{file.name}</p>
          <div className="aloop__row">
            <button className="btn btn--primary btn--sm" onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
            <label className="field field--inline">
              <span className="field__label">Speed</span>
              <select className="select select--sm" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {SPEEDS.map((s) => (
                  <option key={s} value={s}>{Math.round(s * 100)}%</option>
                ))}
              </select>
            </label>
            <span className="aloop__time">{clock(at)} / {clock(duration)}</span>
          </div>
          <input className="aloop__seek" type="range" min={0} max={duration} step={0.1} value={at} aria-label="Position" aria-valuetext={clock(at)} onChange={(e) => seek(Number(e.target.value))} />
          <div className="aloop__row">
            <button className="btn btn--secondary btn--sm" onClick={() => mark('from')}>Start loop here</button>
            <button className="btn btn--secondary btn--sm" onClick={() => mark('to')}>End loop here</button>
            <label className="field--check pg__check">
              <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Loop
            </label>
          </div>
          <p className="aloop__range" role="status">{on ? `Looping ${clock(loop.from)} to ${clock(loop.to)}.` : ''}</p>
        </>
      )}
    </section>
  );
}
