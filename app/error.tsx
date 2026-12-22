'use client';

import { useEffect } from 'react';
import { Problem } from '@/components/Problem';

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <Problem title="This page stopped working" action={<button className="btn btn--primary" onClick={() => retry()}>Try again</button>}>
      Your practice, plan and pieces are still saved on this device. If trying again does not help, reload the page.
    </Problem>
  );
}
