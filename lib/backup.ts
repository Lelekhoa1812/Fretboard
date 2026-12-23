/**
 * Everything the app keeps on this device, as one file to load on another. The file holds what
 * the learner made or did; it leaves out this device's private sync key, which is a secret, and
 * an answer that was still arriving.
 */
export const BACKUP_KEYS = [
  'fretboard.progress.v1',
  'fretboard.mastery.v1',
  'fretboard.learned.v1',
  'fretboard.learner.v1',
  'fretboard.notetrainer.v1',
  'fretboard.metronome.v1',
  'fretboard.workbench.v2',
  'fretboard.playground.v1',
  'fretboard.playground.current',
  'fretboard.playground.mine',
  'fretboard.playground.open',
  'fretboard.playground.tab',
  'fretboard.playground.instrument',
  'fretboard.playalong.v1',
  'fretboard.main',
  'fretboard.welcomed',
  'fretboard.lesson.open',
  'fretboard.coach.v1',
  'fretboard.coach.history.v1',
  'fretboard.voice.rate.v1',
  'fretboard.voice.barge.v1',
  'fretboard.feedback.v1',
] as const;
const MAX_CHARS = 12_000_000;

export interface Backup {
  app: 'fretboard';
  version: 1;
  savedAt: string;
  data: Record<string, string>;
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function makeBackup(store: Store, at = new Date()): Backup {
  const data: Record<string, string> = {};
  for (const k of BACKUP_KEYS) {
    const v = store.getItem(k);
    if (v !== null) data[k] = v;
  }
  return { app: 'fretboard', version: 1, savedAt: at.toISOString(), data };
}

const count = (n: number, one: string) => `${n.toLocaleString('en-AU')} ${one}${n === 1 ? '' : 's'}`;
const parsed = (s: string | undefined): any => {
  try {
    return JSON.parse(s ?? 'null');
  } catch {
    return null;
  }
};

/** What is in a backup, in words the learner can check before replacing anything. */
export function describeBackup(b: Backup): string[] {
  const p = parsed(b.data['fretboard.progress.v1']);
  const minutes = Object.values((p?.minutes ?? {}) as Record<string, number>).reduce((a, m) => a + (Number(m) || 0), 0);
  const skills = Object.keys(parsed(b.data['fretboard.mastery.v1'])?.skills ?? {}).length;
  const mine = parsed(b.data['fretboard.playground.mine']);
  const pieces = Array.isArray(mine) ? mine.length : 0;
  return [
    ...(minutes ? [`${count(Math.round(minutes), 'minute')} of practice`] : []),
    ...(p?.plan?.title ? [`the plan “${String(p.plan.title).slice(0, 80)}”`] : []),
    ...(skills ? [count(skills, 'practised skill')] : []),
    ...(pieces ? [count(pieces, 'piece')] : []),
  ];
}

/** Reads a file back. Only the app's own keys are taken from it, and only when every one is sound. */
export function readBackup(text: string): { backup: Backup } | { error: string } {
  const wrong = { error: 'This is not a Fretboard backup. Choose the .json file that “Save a backup” made.' };
  if (text.length > MAX_CHARS) return { error: 'This file is too large to be a Fretboard backup.' };
  const raw = parsed(text);
  if (raw?.app !== 'fretboard' || typeof raw.data !== 'object' || !raw.data) return wrong;
  if (raw.version !== 1) return { error: 'This backup was made by a newer version of Fretboard. Reload the page, then try again.' };
  const data: Record<string, string> = {};
  for (const k of BACKUP_KEYS) {
    const v = raw.data[k];
    if (v === undefined) continue;
    if (typeof v !== 'string') return wrong;
    // What the app stores as JSON must still be JSON, or a screen would open on nothing.
    if (/^[[{]/.test(v) && parsed(v) === null) return { error: 'This backup is damaged, so nothing was changed.' };
    data[k] = v;
  }
  if (!Object.keys(data).length) return { error: 'This backup is empty, so nothing was changed.' };
  return { backup: { app: 'fretboard', version: 1, savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '', data } };
}

/** Replaces what is on this device. If it does not fit, everything is put back as it was. */
export function applyBackup(b: Backup, store: Store): boolean {
  const before = new Map(BACKUP_KEYS.map((k) => [k, store.getItem(k)] as const));
  const write = (k: string, v: string | null | undefined) => (v == null ? store.removeItem(k) : store.setItem(k, v));
  try {
    for (const k of BACKUP_KEYS) store.removeItem(k);
    for (const k of BACKUP_KEYS) write(k, b.data[k]);
    return true;
  } catch {
    for (const k of BACKUP_KEYS) store.removeItem(k);
    before.forEach((v, k) => write(k, v));
    return false;
  }
}
