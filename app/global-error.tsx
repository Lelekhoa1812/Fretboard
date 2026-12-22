'use client';

import { useEffect } from 'react';
import { Problem } from '@/components/Problem';
import './globals.css';

/** Stands in for the whole document when the layout itself fails, so it brings its own html and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <html lang="en-AU">
      <body>
        <title>Fretboard stopped working</title>
        <Problem title="Fretboard stopped working" action={<button className="btn btn--primary" onClick={() => retry()}>Try again</button>}>
          Your practice, plan and pieces are still saved on this device. If trying again does not help, reload the page.
        </Problem>
      </body>
    </html>
  );
}
