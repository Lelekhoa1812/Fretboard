/** Runs that outlive their request (resumable ones), so Stop can still abort them. One that runs on another instance is stopped through the stream store. */
const runs = new Map<string, AbortController>();
export const trackRun = (id: string, c: AbortController) => {
  runs.set(id, c);
  return () => runs.delete(id);
};
/** True when the run was on this instance and has been stopped. */
export const cancelRun = (id: string): boolean => {
  const run = runs.get(id);
  run?.abort();
  return runs.delete(id);
};
