'use client';

import { hasStrings } from '@/lib/theory/instruments';
import { IconTune } from './icons';
import { useShell } from './shell';
import { useWorkbench } from './state';

/** Straight to the string tuner, on every instrument that has strings. */
export function TuneButton({ className }: { className: string }) {
  const { state } = useWorkbench();
  const { openTuner } = useShell();
  if (!hasStrings(state.instrument)) return null;
  return (
    <button type="button" className={className} onClick={openTuner}>
      <IconTune width={16} height={16} /> Tune
    </button>
  );
}
