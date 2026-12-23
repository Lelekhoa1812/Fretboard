'use client';

import { useEffect } from 'react';

/**
 * What a phone needs for practising: the screen stays on while something is playing or listening,
 * an iPhone plays the app's sound even with its silent switch on, and saved work is not cleared
 * to make room.
 */

type Lock = { release: () => Promise<void> };
let holders = 0;
let lock: Lock | null = null;
let asking = false;

async function sync() {
  if (typeof document === 'undefined') return;
  const wakeLock = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
  if (!wakeLock) return;
  if (!holders) {
    void lock?.release().catch(() => {});
    lock = null;
    return;
  }
  if (lock || asking || document.hidden) return;
  asking = true;
  try {
    const got = (await wakeLock.request('screen')) as Lock & { addEventListener?: (e: string, f: () => void) => void };
    // The system takes it back when the page is hidden; it is asked for again on return.
    got.addEventListener?.('release', () => {
      if (lock === got) lock = null;
    });
    lock = got;
  } catch {
    /* low battery or not allowed: the screen dims as usual */
  }
  asking = false;
  if (!holders) void sync();
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void sync());

/** Keeps the screen on until the returned function is called. */
export function keepAwake(): () => void {
  holders++;
  void sync();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    holders--;
    void sync();
  };
}

export function useKeepAwake(on: boolean) {
  useEffect(() => (on ? keepAwake() : undefined), [on]);
}

let listening = 0;
const session = () => (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { audioSession?: { type: string } }).audioSession);

/**
 * Safari's say in how sound is treated. "playback" is heard with the silent switch on, but cannot
 * record, so while a microphone is open the choice is handed back to the browser.
 */
export function playSession() {
  const s = session();
  if (s) s.type = listening ? 'auto' : 'playback';
}

/** getUserMedia, with the screen kept on until every track of the stream is stopped. */
export async function openMic(constraints: MediaStreamConstraints): Promise<MediaStream> {
  listening++;
  const s = session();
  if (s) s.type = 'auto';
  let awake = () => {};
  const closed = () => {
    listening--;
    awake();
    if (!listening && s) s.type = 'playback';
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints);
  } catch (e) {
    closed();
    throw e;
  }
  awake = keepAwake();
  let live = stream.getTracks().length;
  for (const track of stream.getTracks()) {
    const stop = track.stop.bind(track);
    let stopped = false;
    track.stop = () => {
      stop();
      if (stopped) return;
      stopped = true;
      if (--live === 0) closed();
    };
  }
  return stream;
}

/** Asks the browser not to clear what is saved here. Firefox would interrupt with a question, so it is left out. */
export function keepSaved() {
  if (typeof navigator === 'undefined' || /firefox/i.test(navigator.userAgent)) return;
  void navigator.storage?.persist?.().catch(() => false);
}
