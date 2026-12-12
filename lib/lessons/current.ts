/**
 * The lesson step the user has open, so the coach can answer "I don't get
 * this step" in context. Kept in memory only; it is sent as workspace data.
 */
let current: string | undefined;

export function setCurrentLesson(text: string | undefined) {
  current = text?.slice(0, 160);
}

export function currentLesson(): string | undefined {
  return current;
}

/** The lesson the learner is part-way through, kept on this device so a reload picks it up. */
export interface OpenLesson {
  title: string;
  unit?: string;
  step: number;
  steps: number;
}

const OPEN_KEY = 'fretboard.lesson.open';

function readKept(): (OpenLesson & { done?: boolean }) | null {
  try {
    const v = JSON.parse(localStorage.getItem(OPEN_KEY) ?? 'null');
    return v && typeof v.title === 'string' && Number.isInteger(v.step) && Number.isInteger(v.steps) && v.step >= 0 && v.step < v.steps ? v : null;
  } catch {
    return null;
  }
}

/** The lesson under way, or null when there is none or the last one was finished. */
export function readOpenLesson(): OpenLesson | null {
  const v = readKept();
  return v && !v.done ? { title: v.title, unit: v.unit, step: v.step, steps: v.steps } : null;
}

/** Whether the kept lesson is this one and was finished, so its card is not reopened as under way. */
export function lessonFinished(title: string): boolean {
  const v = readKept();
  return !!v && v.done === true && v.title === title;
}

/** Keeps the lesson under way, or marks it finished with done. */
export function keepOpenLesson(l: OpenLesson, done = false) {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify(done ? { ...l, done: true } : l));
  } catch {
    /* not kept */
  }
}
