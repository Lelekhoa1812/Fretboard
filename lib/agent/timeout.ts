/**
 * A run the server stopped (a step or the whole answer ran out of time) ends with a bare "abort", which the
 * chat shows as nothing at all. Unless the user stopped it themselves, say what happened as an error, so the
 * chat offers "Try again".
 */
export function timeoutAsError<T extends { type: string }>(stream: ReadableStream<T>, userStopped: () => boolean, onTimeout?: (reason: string) => void): ReadableStream<T> {
  return stream.pipeThrough(
    new TransformStream<T, T>({
      transform(chunk, ctl) {
        if (chunk.type === 'abort' && !userStopped()) {
          onTimeout?.((chunk as { reason?: string }).reason ?? '');
          ctl.enqueue({ type: 'error', errorText: 'The coach took too long to answer this time (the model service was slow). Your message is kept; try again.' } as unknown as T);
          return;
        }
        ctl.enqueue(chunk);
      },
    }),
  );
}
