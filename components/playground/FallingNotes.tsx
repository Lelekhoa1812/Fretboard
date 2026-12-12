'use client';

import { useEffect, useRef } from 'react';
import { isBlack, keyboardLayout } from '@/lib/theory/piano';
import { trackColour, type Score } from '@/lib/playground/score';

interface Props {
  score: Score;
  /** The beat now; read every frame. */
  beat: () => number;
  lo: number;
  hi: number;
  keyWidth: number;
  height: number;
  /** Seconds of music visible above the keyboard. */
  window?: number;
  /** Tracks drawn dimmed: the hand the app plays while the learner practises the other. */
  dim?: Set<number>;
  /** Keys the learner is holding, drawn as a glow on the hit line. */
  held?: () => Iterable<number>;
  /** Write each note's name on it, near where it lands. */
  names?: (midi: number) => string;
}

interface Ripple {
  x: number;
  r: number;
  life: number;
  colour: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  colour: string;
}

/**
 * Notes fall towards the keyboard and land on their keys as they sound, like a piano lesson
 * video: each track (hand) has its own neon colour, sounding notes glow and throw sparks off the
 * hit line. Drawn on a canvas each frame from the player's clock, so it stays in time with the
 * audio. Respects reduced motion: no sparks, no glow.
 */
export function FallingNotes({ score, beat, lo, hi, keyWidth, height, window: seconds = 3.2, dim, held, names }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const keys = keyboardLayout(lo, hi);
  const whites = keys.filter((k) => !k.black).length;
  const W = whites * keyWidth;

  // Latest props for the drawing loop, without restarting it on every render.
  const live = useRef({ score, beat, dim, held, seconds, names });
  live.current = { score, beat, dim, held, seconds, names };

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const xOf = new Map(keys.map((k) => [k.midi, k.black ? { x: (k.x + 0.3) * keyWidth - keyWidth * 0.31, w: keyWidth * 0.62 } : { x: k.x * keyWidth, w: keyWidth }]));
    const sparks: Spark[] = [];
    const ripples: Ripple[] = [];
    let wasOn = new Set<object>();
    let raf = 0;
    let lastBeat = -1;

    const draw = () => {
      const { score: s, beat: b, dim: d, held: h, seconds: sec, names: nm } = live.current;
      const now = b();
      const span = (sec * s.bpm) / 60; // beats visible
      const hit = height - 2;
      const y = (beat: number) => hit - ((beat - now) / span) * hit;

      // Stage: near-black with a faint lane at every C, so octaves read at a glance.
      ctx.clearRect(0, 0, W, height);
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, '#05060a');
      bg.addColorStop(1, '#0d0f16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, height);
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (const k of keys) if (!k.black && k.midi % 12 === 0) ctx.fillRect(k.x * keyWidth, 0, 1, height);
      // Bar lines drift down with the music.
      const bar = (s.meter[0] * 4) / s.meter[1];
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let bl = Math.ceil(now / bar) * bar; bl <= now + span; bl += bar) ctx.fillRect(0, Math.round(y(bl)), W, 1);

      // Soft rings of light spread from where notes land, behind the notes, like a lesson video.
      if (!calm) {
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          rp.r += 2.2;
          rp.life -= 0.012;
          if (rp.life <= 0) {
            ripples.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = rp.life * 0.22;
          ctx.strokeStyle = rp.colour;
          ctx.lineWidth = 14;
          ctx.shadowColor = rp.colour;
          ctx.shadowBlur = 24;
          ctx.beginPath();
          ctx.arc(rp.x, hit, rp.r, Math.PI, 2 * Math.PI);
          ctx.stroke();
          ctx.restore();
        }
      }
      const nowOn = new Set<object>();
      const sounding: { x: number; w: number; colour: string }[] = [];
      // White-key notes first so black-key notes, which are narrower, sit on top.
      const visible = s.notes
        .filter((n) => n.start < now + span && n.start + n.dur > now - 0.05 && xOf.has(n.midi) && !s.tracks.find((t) => t.id === n.track)?.muted)
        .sort((a, c) => Number(isBlack(a.midi)) - Number(isBlack(c.midi)));
      for (const n of visible) {
        const k = xOf.get(n.midi)!;
        const colour = trackColour(s.tracks.findIndex((t) => t.id === n.track));
        const top = y(n.start + n.dur);
        const bottom = Math.min(hit, y(n.start));
        if (bottom - top < 1) continue;
        const on = n.start <= now && now < n.start + n.dur;
        const faded = d?.has(n.track);
        const x = k.x + 2;
        const w = k.w - 4;
        const r = Math.min(5, w / 2.5);
        ctx.save();
        ctx.globalAlpha = faded ? 0.35 : 1;
        if (!calm) {
          ctx.shadowColor = colour;
          ctx.shadowBlur = on ? 22 : 10;
        }
        ctx.beginPath();
        ctx.roundRect(x, top, w, bottom - top, r);
        ctx.fillStyle = on ? colour : `${colour}26`;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = colour;
        ctx.stroke();
        ctx.restore();
        // Note names, Synthesia-style, written just above where the note lands.
        if (nm && w >= 13 && bottom - top >= 14) {
          ctx.save();
          ctx.globalAlpha = faded ? 0.4 : 1;
          ctx.fillStyle = on ? '#111' : colour;
          ctx.font = `700 ${Math.min(11, w * 0.62)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(nm(n.midi), k.x + k.w / 2, bottom - 5);
          ctx.restore();
        }
        if (on) nowOn.add(n);
        if (on && !faded) {
          sounding.push({ x: k.x + k.w / 2, w: k.w, colour });
          if (!wasOn.has(n) && !calm && ripples.length < 40) ripples.push({ x: k.x + k.w / 2, r: k.w, life: 1, colour });
        }
      }

      // The hit line, lit where notes land.
      const line = ctx.createLinearGradient(0, 0, W, 0);
      line.addColorStop(0, 'rgba(255,90,140,0.55)');
      line.addColorStop(1, 'rgba(255,216,74,0.55)');
      ctx.save();
      if (!calm) {
        ctx.shadowColor = sounding.length ? sounding[0].colour : 'rgba(255,160,120,0.8)';
        ctx.shadowBlur = sounding.length ? 16 : 8;
      }
      ctx.fillStyle = line;
      ctx.fillRect(0, hit - 1, W, 3);
      ctx.restore();
      for (const p of sounding) {
        if (!calm) {
          const g = ctx.createRadialGradient(p.x, hit, 0, p.x, hit, p.w * 1.6);
          g.addColorStop(0, `${p.colour}cc`);
          g.addColorStop(1, `${p.colour}00`);
          ctx.fillStyle = g;
          ctx.fillRect(p.x - p.w * 1.6, hit - p.w * 1.6, p.w * 3.2, p.w * 1.6 + 2);
          // A few sparks a frame while it sounds; none when paused.
          if (now !== lastBeat) for (let i = 0; i < 2; i++) sparks.push({ x: p.x + (Math.random() - 0.5) * p.w, y: hit, vx: (Math.random() - 0.5) * 0.6, vy: -0.6 - Math.random() * 1.6, life: 1, colour: p.colour });
        }
      }
      for (const m of h?.() ?? []) {
        const k = xOf.get(m);
        if (!k) continue;
        ctx.fillStyle = 'rgba(160,190,255,0.9)';
        ctx.fillRect(k.x + 1, hit - 4, k.w - 2, 6);
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.015;
        p.life -= 0.02;
        if (p.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.colour;
        ctx.fillRect(p.x, p.y, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
      if (sparks.length > 600) sparks.splice(0, sparks.length - 600);
      lastBeat = now;
      wasOn = nowOn;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // The layout decides the canvas size; everything else is read live each frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, height, keyWidth, lo, hi]);

  return <canvas ref={ref} className="falling" style={{ width: W, height }} aria-hidden />;
}
