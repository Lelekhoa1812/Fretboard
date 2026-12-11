'use client';

import { setLevel, useProgress, type ProgressData } from '@/lib/progress/store';

export const LEVELS: { id: NonNullable<ProgressData['level']>; label: string }[] = [
  { id: 'beginner', label: 'Beginner' },
  { id: 'intermediate', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
  { id: 'expert', label: 'Expert' },
];

/** Four rising bars; as many are filled as the level is high. Auto shows them all outlined. */
function LevelIcon({ filled }: { filled: number }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={2.5 + i * 4.25}
          y={14 - i * 3.5}
          width="3"
          height={4 + i * 3.5}
          rx="1"
          fill={i < filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="1.25"
          strokeDasharray={filled === 0 ? '2 1.5' : undefined}
        />
      ))}
    </svg>
  );
}

/**
 * Level choice in the chat input, shown at rest as an icon only. A native select
 * sits invisibly over the icon, so one click opens the named list.
 * Saved with progress and shared with the Practice panel.
 */
export function LevelPicker() {
  const p = useProgress();
  const idx = LEVELS.findIndex((l) => l.id === p.level);
  const name = idx >= 0 ? LEVELS[idx].label : 'Auto';
  return (
    <span className="icon-btn levelpick" title={`Your level: ${name}`}>
      <LevelIcon filled={idx + 1} />
      <select
        className="levelpick__select"
        aria-label={`Your level: ${name}`}
        value={p.level ?? ''}
        onChange={(e) => setLevel((e.target.value || null) as ProgressData['level'])}
      >
        <option value="">Auto (coach judges)</option>
        {LEVELS.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </span>
  );
}
