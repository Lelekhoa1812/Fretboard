import { parseChordSymbol } from '../theory/chords';
import { getTuning, type Tuning } from '../theory/instruments';
import { parseNote, noteLabel } from '../theory/notes';
import { SCALE_BY_ID, buildScale } from '../theory/scales';
import { findVoicings } from '../theory/voicings';
import { GROOVE_BY_ID, describePattern } from '../theory/rhythm';

/**
 * A printable handout for a lesson or a practice plan: plain, self-contained
 * HTML a learner or teacher can print or save as PDF. Every fact on it comes
 * from the theory engine, the same as on screen.
 */

export interface HandoutStep {
  title: string;
  text: string;
  show?: { chord?: string; root?: string; scale?: string; notes?: string[] };
  groove?: string;
  chords?: string[];
  bpm?: number;
  check?: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function chordLine(symbol: string, tuning: Tuning): string | null {
  const c = parseChordSymbol(symbol);
  if (!c) return null;
  const v = findVoicings(c, tuning, { limit: 1, maxFret: 12 })[0];
  return v ? `${c.label}: ${v.frets.map((f) => (f === null ? 'x' : f)).join(' ')} (lowest string first)` : c.label;
}

function stepFacts(st: HandoutStep, tuning: Tuning): string[] {
  const out: string[] = [];
  if (st.show?.chord) {
    const l = chordLine(st.show.chord, tuning);
    if (l) out.push(`Chord: ${l}`);
  }
  if (st.show?.scale && st.show.root) {
    const r = parseNote(st.show.root);
    const t = SCALE_BY_ID.get(st.show.scale);
    if (r && t) {
      const sc = buildScale(r, t);
      out.push(`Scale: ${sc.label}: ${sc.degrees.map((d) => `${d.label} (${d.interval})`).join(', ')}`);
    }
  }
  if (st.show?.notes?.length) out.push(`Notes: ${st.show.notes.map((n) => (parseNote(n) ? noteLabel(parseNote(n)!) : n)).join(', ')}`);
  const g = st.groove ? GROOVE_BY_ID.get(st.groove) : undefined;
  if (g) out.push(`Rhythm: ${g.name}, ${g.meter}, about ${st.bpm ?? Math.round((g.bpm[0] + g.bpm[1]) / 2)} bpm. Count: ${describePattern(g.pattern, g.meter, g.perBeat)}.`);
  if (st.chords?.length) {
    const lines = st.chords.map((c) => chordLine(c, tuning)).filter((x): x is string => !!x);
    if (lines.length) out.push(`Chords to play: ${lines.join('; ')}`);
  }
  if (st.check) out.push(`Check yourself: the ${st.check.replace(/_/g, ' ')} quiz in Fretboard.`);
  return out;
}

const STYLE = `
  body { font: 15px/1.55 Georgia, 'Iowan Old Style', serif; color: #15171c; max-width: 680px; margin: 32px auto; padding: 0 20px; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  .meta { color: #464a55; font: 13px/1.4 system-ui, sans-serif; margin: 0 0 20px; }
  h2 { font-size: 17px; margin: 22px 0 6px; }
  ol.steps { padding-left: 20px; }
  .facts { font: 13px/1.5 ui-monospace, Menlo, monospace; color: #2a2d35; margin: 6px 0 0; padding-left: 16px; }
  .box { display: inline-block; width: 12px; height: 12px; border: 1.5px solid #15171c; margin-right: 8px; vertical-align: -1px; }
  footer { margin-top: 32px; color: #6a6f7b; font: 12px system-ui, sans-serif; border-top: 1px solid #d9d9d0; padding-top: 8px; }
  @media print { body { margin: 0 auto; } a { color: inherit; } }
`;

function page(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}<footer>Made with Fretboard · fretboard-ten.vercel.app</footer></body></html>`;
}

export function lessonHandout(
  lesson: { title: string; level: string; objective: string; minutes: number; steps: HandoutStep[] },
  instrument = 'guitar',
  tuningId = 'standard',
): string {
  const tuning = getTuning(instrument, tuningId);
  const steps = lesson.steps
    .map((st) => {
      const facts = stepFacts(st, tuning);
      return `<li><h2>${esc(st.title)}</h2><p>${esc(st.text)}</p>${facts.length ? `<ul class="facts">${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}</li>`;
    })
    .join('');
  const checklist = lesson.steps.map((st) => `<p><span class="box"></span>${esc(st.title)}</p>`).join('');
  return page(
    lesson.title,
    `<h1>${esc(lesson.title)}</h1><p class="meta">${esc(lesson.level[0].toUpperCase() + lesson.level.slice(1))} · about ${lesson.minutes} minutes · ${esc(tuning.name)}</p><p><strong>By the end:</strong> ${esc(lesson.objective)}</p><ol class="steps">${steps}</ol><h2>Practice checklist</h2>${checklist}`,
  );
}

export function planHandout(
  plan: { title: string; goal: string; minutesPerDay: number; days: { label: string; focus: string; items: { title: string; minutes: number; detail?: string; show?: { chord?: string; root?: string; scale?: string } }[] }[] },
  instrument = 'guitar',
  tuningId = 'standard',
): string {
  const tuning = getTuning(instrument, tuningId);
  const days = plan.days
    .map(
      (d) =>
        `<h2>${esc(d.label)} · ${esc(d.focus)}</h2>${d.items
          .map((it) => {
            const facts = it.show ? stepFacts({ title: it.title, text: '', show: it.show }, tuning) : [];
            return `<p><span class="box"></span><strong>${esc(it.title)}</strong> · ${it.minutes} min${it.detail ? `<br>${esc(it.detail)}` : ''}${facts.length ? `<br><span class="facts">${esc(facts.join(' · '))}</span>` : ''}</p>`;
          })
          .join('')}`,
    )
    .join('');
  return page(plan.title, `<h1>${esc(plan.title)}</h1><p class="meta">About ${plan.minutesPerDay} minutes a day · ${esc(tuning.name)}</p><p><strong>Goal:</strong> ${esc(plan.goal)}</p>${days}`);
}

/** Open the handout in a new tab and bring up the print dialog (Save as PDF is there too). */
export function printHandout(html: string): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch {
      /* the user can print from the tab */
    }
  }, 400);
  return true;
}
