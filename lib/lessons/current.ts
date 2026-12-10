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
