import type { WorkbenchState } from '@/components/state';
import { getQuality } from './theory/chords';
import { INSTRUMENT_BY_ID, isTuning } from './theory/instruments';
import { mod12, parseNote, pc } from './theory/notes';
import { SCALE_BY_ID } from './theory/scales';

/**
 * A link that opens what is on the neck: the chord, scale, key or notes on the same instrument,
 * tuning and capo. Everything in it is checked on the way in, since anyone can write one.
 *   /?show=chord&root=D&type=maj7&on=guitar&tuning=standard@2&shape=x-0-2-2-2-0
 */
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const SHOW = { chords: 'chord', scales: 'scale', keys: 'key', notes: 'notes' } as const;
type Shared = Pick<WorkbenchState, 'instrument' | 'tuning' | 'view' | 'rootPc' | 'chordQuality' | 'scaleType' | 'keyScale' | 'voicingId' | 'range' | 'notePcs' | 'tapped' | 'coachNotes'>;

export function shareQuery(s: Shared): string {
  const q = new URLSearchParams();
  // A set of notes the coach put up is shared as notes, whichever view it is drawn over.
  const notes = s.coachNotes?.length ? s.coachNotes : s.view === 'notes' ? s.notePcs : null;
  q.set('show', notes ? 'notes' : SHOW[s.view]);
  if (notes) {
    if (notes.length) q.set('notes', [...new Set(notes.map(mod12))].map((p) => NAMES[p]).join('.'));
    if (s.view === 'notes' && !s.coachNotes?.length && s.tapped.length) q.set('at', s.tapped.join('.'));
  } else {
    q.set('root', NAMES[mod12(s.rootPc)]);
    q.set('type', s.view === 'chords' ? s.chordQuality : s.view === 'scales' ? s.scaleType : s.keyScale);
    if (s.view === 'chords' && s.voicingId) q.set('shape', s.voicingId);
    if (s.range && !s.voicingId) q.set('frets', s.range.join('-'));
  }
  q.set('on', s.instrument);
  if (s.tuning !== INSTRUMENT_BY_ID.get(s.instrument)?.tunings[0].id) q.set('tuning', s.tuning);
  return q.toString();
}

/** What a link asks for, or null when it is not one of these or names something the app does not have. */
export function readShare(search: string): Partial<WorkbenchState> | null {
  const q = new URLSearchParams(search);
  const view = (Object.keys(SHOW) as Array<keyof typeof SHOW>).find((v) => SHOW[v] === q.get('show'));
  if (!view) return null;
  const inst = INSTRUMENT_BY_ID.get(q.get('on') as never);
  const out: Partial<WorkbenchState> = { view, caption: null, coachNotes: null, voicingId: null, range: null };
  if (inst) {
    const t = q.get('tuning');
    out.instrument = inst.id;
    out.tuning = t && t.length <= 48 && isTuning(inst.id, t) ? t : inst.tunings[0].id;
  }
  if (view === 'notes') {
    const pcs = (q.get('notes') ?? '').split('.').slice(0, 12).map((n) => parseNote(n)).filter((n) => n !== null).map((n) => pc(n!));
    out.notePcs = [...new Set(pcs)];
    out.tapped = (q.get('at') ?? '').split('.').slice(0, 24).filter((k) => /^(k:\d{2,3}|[0-5]:\d{1,2})$/.test(k));
    return out;
  }
  const root = parseNote(q.get('root') ?? '');
  if (!root) return null;
  out.rootPc = pc(root);
  const type = q.get('type') ?? '';
  if (view === 'chords') {
    out.chordQuality = getQuality(type)?.id ?? 'maj';
    const shape = q.get('shape');
    if (shape && /^(inv[0-3]|(x|\d{1,2})(-(x|\d{1,2})){3,5})$/.test(shape)) out.voicingId = shape;
  } else {
    const scale = SCALE_BY_ID.get(type);
    const ok = scale && (view === 'scales' || scale.heptatonic) ? scale.id : 'major';
    if (view === 'scales') out.scaleType = ok;
    else out.keyScale = ok;
  }
  const r = /^(\d{1,2})-(\d{1,2})$/.exec(q.get('frets') ?? '');
  if (r && Number(r[1]) < Number(r[2]) && Number(r[2]) <= 24) out.range = [Number(r[1]), Number(r[2])];
  return out;
}
