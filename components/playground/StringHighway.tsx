'use client';

import { useEffect, useRef, useState } from 'react';
import type { PNote } from '@/lib/playground/score';

interface Props {
  /** The learner's notes, each with a string and fret. */
  notes: PNote[];
  beat: () => number;
  bpm: number;
  /** Open-string pitches, lowest string first; drawn highest on top, as in tab. */
  strings: number[];
  stringNames: string[];
  /** What is written on a note: the fret, or the finger on bowed strings. */
  label: (n: PNote) => string;
  colour?: string;
  height?: number;
  /** Seconds of music ahead of the hit line. */
  window?: number;
  /** Where the learner is holding ("string:fret"), lit at the hit line. */
  held?: () => Iterable<string>;
  /** Notes the music is waiting for, drawn pulsing at the hit line. */
  waiting?: () => number[] | null;
}

const LANE_COLOURS = ['#ff4f8b', '#ffd84a', '#4fd2ff', '#9dff6a', '#ff9d3d', '#c18bff'];

/**
 * A highway of strings, like Rocksmith or Yousician: one lane per string, the highest on top as
 * in tab, notes travelling right to left onto a hit line, each marked with its fret (or finger).
 * A note lights and rings out as it reaches the line. Drawn on a canvas from the player's clock,
 * so it stays in time with the sound; reduced motion drops the glow and ripples.
 */
export function StringHighway({ notes, beat, bpm, strings, stringNames, label, colour, height = 220, window: seconds = 4, held, waiting }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(720);
  const live = useRef({ notes, beat, bpm, label, held, waiting });
  live.current = { notes, beat, bpm, label, held, waiting };
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const n = strings.length;
    const top = 14;
    const laneH = (height - top - 10) / n;
    const hitX = 64;
    const laneY = (s: number) => top + (n - 1 - s) * laneH + laneH / 2;
    const ripples: Array<{ x: number; y: number; r: number; life: number; c: string }> = [];
    let was = new Set<PNote>();
    let raf = 0;
    const draw = () => {
      const { notes: ns, beat: b, bpm: tempo, label: lab, held: h, waiting: wt } = live.current;
      const now = b();
      const span = (seconds * tempo) / 60;
      const x = (beat: number) => hitX + ((beat - now) / span) * (w - hitX - 8);
      ctx.clearRect(0, 0, w, height);
      ctx.fillStyle = '#07080c';
      ctx.fillRect(0, 0, w, height);
      // Bar lines every four beats, drifting left with the music.
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let bl = Math.ceil(now / 4) * 4; bl <= now + span; bl += 4) ctx.fillRect(Math.round(x(bl)), top - 6, 1, height - top);
      // Strings.
      for (let s = 0; s < n; s++) {
        const y = laneY(s);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(hitX - 6, y - (s < n / 2 ? 1 : 0.5), w, s < n / 2 ? 2 : 1);
        ctx.fillStyle = LANE_COLOURS[(n - 1 - s) % LANE_COLOURS.length];
        ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(stringNames[s] ?? '', 10, y + 4);
      }
      // The hit line.
      ctx.save();
      if (!calm) {
        ctx.shadowColor = '#ffd84a';
        ctx.shadowBlur = 10;
      }
      ctx.fillStyle = 'rgba(255,216,74,0.8)';
      ctx.fillRect(hitX - 1, top - 6, 3, height - top);
      ctx.restore();
      if (!calm)
        for (let i = ripples.length - 1; i >= 0; i--) {
          const r = ripples[i];
          r.r += 1.6;
          r.life -= 0.03;
          if (r.life <= 0) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = r.life * 0.6;
          ctx.strokeStyle = r.c;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      const nowOn = new Set<PNote>();
      const want = new Set(wt?.() ?? []);
      for (const note of ns) {
        if (note.string === undefined || note.start > now + span || note.start + note.dur < now - 0.1) continue;
        const y = laneY(note.string);
        const c = colour ?? LANE_COLOURS[(n - 1 - note.string) % LANE_COLOURS.length];
        const x0 = Math.max(hitX, x(note.start));
        const x1 = x(note.start + note.dur);
        if (x1 < hitX) continue;
        const on = note.start <= now && now < note.start + note.dur;
        const r = Math.min(13, laneH / 2 - 2);
        // The tail: how long the note lasts.
        ctx.fillStyle = `${c}${on ? '88' : '44'}`;
        ctx.fillRect(x0, y - r / 3, Math.max(0, x1 - x0), (r * 2) / 3);
        // The head: the fret to play, reaching the line as the note sounds.
        const hx = x(note.start) < hitX ? hitX : x(note.start);
        ctx.save();
        if (!calm && (on || want.has(note.midi))) {
          ctx.shadowColor = c;
          ctx.shadowBlur = 18;
        }
        ctx.beginPath();
        ctx.roundRect(hx - r, y - r, r * 2, r * 2, 6);
        ctx.fillStyle = on || want.has(note.midi) ? c : '#11131a';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = c;
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = on || want.has(note.midi) ? '#111' : '#fff';
        ctx.font = `800 ${Math.round(r * 1.1)}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(lab(note), hx, y + r * 0.4);
        if (on) {
          nowOn.add(note);
          if (!was.has(note) && !calm && ripples.length < 30) ripples.push({ x: hitX, y, r: r, life: 1, c });
        }
      }
      // What the player holds, as a bright bar on the line of that string.
      for (const key of h?.() ?? []) {
        const s = Number(key.split(':')[0]);
        if (!(s >= 0 && s < n)) continue;
        ctx.fillStyle = 'rgba(160,190,255,0.95)';
        ctx.fillRect(hitX - 4, laneY(s) - 10, 9, 20);
      }
      was = nowOn;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, height, strings, seconds]);

  return (
    <div ref={wrap} className="highway">
      <canvas ref={ref} style={{ width: w, height, display: 'block' }} aria-hidden />
    </div>
  );
}
