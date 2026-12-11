'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { IconCheck, IconNext, IconPrev } from '../icons';

export interface AskOption {
  label: string;
  description?: string;
  recommended?: boolean;
}
export interface AskQuestion {
  question: string;
  header: string;
  multiSelect?: boolean;
  options: AskOption[];
}
export interface AskAnswer {
  header: string;
  question: string;
  picked: string[];
  other?: string;
}
export interface AskOutput {
  answers: AskAnswer[];
  skipped?: boolean;
  note?: string;
}

const OTHER = 'Something else';

/** Cleans what the model sent: drops empty options, puts the recommended one first. */
export function askQuestions(input: unknown): AskQuestion[] {
  const qs = (input as { questions?: unknown })?.questions;
  if (!Array.isArray(qs)) return [];
  return qs
    .filter((q): q is AskQuestion => !!q && typeof q.question === 'string' && Array.isArray(q.options))
    .slice(0, 4)
    .map((q) => {
      const options = q.options.filter((o) => o && typeof o.label === 'string' && o.label.trim()).slice(0, 4);
      const rec = options.findIndex((o) => o.recommended);
      // Only one option can carry the tag; it leads the list.
      const tidy = options.map((o, i) => ({ ...o, recommended: i === rec }));
      if (rec > 0) tidy.unshift(...tidy.splice(rec, 1));
      return { ...q, header: (q.header || 'Question').slice(0, 16), options: tidy };
    })
    .filter((q) => q.options.length >= 2);
}

/**
 * The coach's lead-in to a question card, without a list that repeats the
 * card's options: the text up to the first line naming one of them.
 */
export function askLead(text: string, questions: AskQuestion[]): string {
  // A label, or its part after "by" ("Song (Original) by B" is often written "Song by B").
  const labels = questions
    .flatMap((q) => q.options.flatMap((o) => [o.label.toLowerCase(), o.label.toLowerCase().split(' by ').slice(1).join(' by ')]))
    .filter((l) => l.length > 2);
  const lines = text.split('\n');
  const named = (l: string) => labels.some((x) => l.toLowerCase().includes(x));
  if (lines.filter(named).length < 2) return text;
  return lines.slice(0, lines.findIndex(named)).join('\n').trim();
}

/** What the coach reads back: one line per question. */
export function askSummary(out: AskOutput): string {
  if (out.skipped || !out.answers.some((a) => a.picked.length || a.other)) return 'Skipped';
  return out.answers.map((a) => `${a.header}: ${[...a.picked, ...(a.other ? [a.other] : [])].join(', ') || 'skipped'}`).join(' · ');
}

/**
 * A decision card, modelled on a coding agent's question dialog: one question
 * at a time, each option with a line that tells it apart, the coach's pick
 * tagged Recommended, a free-text "Something else", and a pager for several
 * questions. The answers go back to the coach as the tool's result.
 */
export function AskCard({ questions, output, interactive, onAnswer }: { questions: AskQuestion[]; output?: AskOutput; interactive: boolean; onAnswer: (out: AskOutput) => void }) {
  const id = useId();
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string[][]>(() => questions.map(() => []));
  const [otherOn, setOtherOn] = useState<boolean[]>(() => questions.map(() => false));
  const [other, setOther] = useState<string[]>(() => questions.map(() => ''));
  const [sent, setSent] = useState(false);

  if (!questions.length) return null;

  if (output || sent || !interactive) {
    const answers = output?.answers ?? [];
    return (
      <section className="ask ask--done" aria-label="Your answers">
        {questions.map((q, i) => {
          const a = answers[i];
          const chosen = a ? [...a.picked, ...(a.other ? [a.other] : [])] : [];
          return (
            <p key={i} className="ask__done-row">
              <span className="ask__chip">{q.header}</span>
              <span className={chosen.length ? '' : 'ask__muted'}>{chosen.length ? chosen.join(', ') : output ? 'Skipped' : 'Not answered'}</span>
            </p>
          );
        })}
      </section>
    );
  }

  const q = questions[at];
  const multi = !!q.multiSelect;
  const mine = picked[at];
  const count = mine.length + (otherOn[at] && other[at].trim() ? 1 : 0);
  const lastQ = at === questions.length - 1;

  const set = <T,>(arr: T[], v: T) => arr.map((x, i) => (i === at ? v : x));
  const toggle = (label: string) => {
    if (multi) setPicked(set(picked, mine.includes(label) ? mine.filter((x) => x !== label) : [...mine, label]));
    else {
      setPicked(set(picked, [label]));
      setOtherOn(set(otherOn, false));
    }
  };
  const toggleOther = () => {
    const on = !otherOn[at];
    setOtherOn(set(otherOn, on));
    if (!multi && on) setPicked(set(picked, []));
    if (on) requestAnimationFrame(() => document.getElementById(`${id}-other`)?.focus());
  };
  const submit = (finalPicked = picked, finalOn = otherOn) => {
    const answers = questions.map((qq, i) => ({
      header: qq.header,
      question: qq.question,
      picked: finalPicked[i],
      ...(finalOn[i] && other[i].trim() ? { other: other[i].trim().slice(0, 300) } : {}),
    }));
    setSent(true);
    onAnswer({ answers, ...(answers.every((a) => !a.picked.length && !a.other) ? { skipped: true } : {}) });
  };
  const next = () => (lastQ ? submit() : setAt(at + 1));
  const skip = () => {
    const p = set(picked, [] as string[]);
    const o = set(otherOn, false);
    setPicked(p);
    setOtherOn(o);
    if (lastQ) submit(p, o);
    else setAt(at + 1);
  };
  // Number keys pick an option, as in the dialog this follows.
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type === 'text') return;
    const n = Number(e.key);
    if (n >= 1 && n <= q.options.length) {
      e.preventDefault();
      toggle(q.options[n - 1].label);
    } else if (n === q.options.length + 1) {
      e.preventDefault();
      toggleOther();
    }
  };

  return (
    <section className="ask" aria-label="The coach is asking" onKeyDown={onKey}>
      <fieldset className="ask__set">
        <legend className="ask__question">{q.question}</legend>
        <div className="ask__options" role={multi ? 'group' : 'radiogroup'}>
          {q.options.map((o, i) => {
            const on = mine.includes(o.label);
            return (
              <label key={o.label} className={`ask__option${on ? ' is-on' : ''}`}>
                <input type={multi ? 'checkbox' : 'radio'} name={`${id}-${at}`} checked={on} onChange={() => toggle(o.label)} aria-describedby={o.description ? `${id}-${at}-${i}` : undefined} />
                <span className="ask__box" aria-hidden>{on && <IconCheck width={12} height={12} />}</span>
                <span className="ask__text">
                  <span className="ask__label">
                    {o.label}
                    {o.recommended && <span className="ask__rec">Recommended</span>}
                  </span>
                  {o.description && (
                    <span id={`${id}-${at}-${i}`} className="ask__desc">
                      {o.description}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
          <label className={`ask__option${otherOn[at] ? ' is-on' : ''}`}>
            <input type={multi ? 'checkbox' : 'radio'} name={`${id}-${at}`} checked={otherOn[at]} onChange={toggleOther} />
            <span className="ask__box" aria-hidden>{otherOn[at] && <IconCheck width={12} height={12} />}</span>
            <span className="ask__text">
              <span className="ask__label">{OTHER}</span>
              {otherOn[at] && (
                <input
                  id={`${id}-other`}
                  className="ask__other"
                  type="text"
                  value={other[at]}
                  maxLength={300}
                  placeholder="Type your answer"
                  aria-label="Your own answer"
                  onChange={(e) => setOther(set(other, e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      next();
                    }
                  }}
                />
              )}
            </span>
          </label>
        </div>
      </fieldset>
      <footer className="ask__foot">
        {questions.length > 1 && (
          <span className="ask__pager">
            <button className="ask__nav" onClick={() => setAt(at - 1)} disabled={at === 0} aria-label="Previous question">
              <IconPrev width={14} height={14} />
            </button>
            <span aria-live="polite">
              {at + 1} of {questions.length}
            </span>
            <button className="ask__nav" onClick={() => setAt(at + 1)} disabled={lastQ} aria-label="Next question">
              <IconNext width={14} height={14} />
            </button>
          </span>
        )}
        <span className="ask__count">{count} selected</span>
        <span className="ask__actions">
          <button className="btn btn--ghost btn--sm" onClick={skip}>
            Skip
          </button>
          <button className="btn btn--primary btn--sm" onClick={next} disabled={count === 0}>
            {lastQ ? 'Send' : 'Next'}
          </button>
        </span>
      </footer>
    </section>
  );
}
