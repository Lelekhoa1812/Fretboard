'use client';

import { setLevel, useProgress, type ProgressData } from '@/lib/progress/store';

export const LEVELS: { id: NonNullable<ProgressData['level']>; label: string }[] = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'expert', label: 'Expert' },
];

/** Compact level choice in the chat input. Saved with progress, shared with the Practice panel. */
export function LevelPicker() {
  const p = useProgress();
  return (
    <label className="levelpick" title="Your level: the coach pitches answers to this">
      <span className="sr-only">Your level</span>
      <select
        className="levelpick__select"
        value={p.level ?? ''}
        onChange={(e) => setLevel((e.target.value || null) as ProgressData['level'])}
      >
        <option value="">Auto level</option>
        {LEVELS.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
