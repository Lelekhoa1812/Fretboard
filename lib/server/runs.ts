/** Runs that outlive their request (resumable ones), so Stop can still abort them. Best effort: per instance. */
const runs = new Map<string, AbortController>();
export const trackRun = (id: string, c: AbortController) => {
  runs.set(id, c);
  return () => runs.delete(id);
};
export const cancelRun = (id: string) => {
  runs.get(id)?.abort();
  runs.delete(id);
};
