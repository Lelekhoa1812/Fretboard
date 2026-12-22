'use client';

import { useRef, useState } from 'react';
import { applyBackup, describeBackup, makeBackup, readBackup, type Backup as BackupFile } from '@/lib/backup';

const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Save everything on this device to a file, or replace it with a file from another. */
export function Backup() {
  const input = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState<BackupFile | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);

  const save = () => {
    const b = makeBackup(localStorage);
    const url = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `fretboard-backup-${b.savedAt.slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote({ text: `Saved ${a.download}.` });
  };

  return (
    <section className="plan backup" aria-labelledby="backup-h">
      <h3 id="backup-h" className="section-h">Back up or move device</h3>
      <p className="practice__note">One file holds your practice, plan, skills, pieces, settings and coach conversations. Clearing this browser's data removes them, so keep a copy.</p>
      {ready ? (
        <div role="group" aria-label="Load this backup">
          <p className="backup__what">
            {ready.savedAt && <>Saved {new Date(ready.savedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}. </>}
            It holds {list(describeBackup(ready)) || 'your settings'}. Loading it replaces everything here.
          </p>
          <div className="danger__row">
            <button
              className="btn btn--danger btn--sm"
              onClick={() => {
                if (applyBackup(ready, localStorage)) window.location.reload();
                else {
                  setReady(null);
                  setNote({ text: 'This browser does not have room for the backup, so nothing was changed.', bad: true });
                }
              }}
            >
              Replace what is here
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setReady(null)}>Keep what is here</button>
          </div>
        </div>
      ) : (
        <div className="danger__row">
          <button className="btn btn--secondary btn--sm" onClick={save}>Save a backup</button>
          <button className="btn btn--ghost btn--sm" onClick={() => input.current?.click()}>Load a backup…</button>
        </div>
      )}
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        aria-label="Backup file"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const r = readBackup(await f.text());
          if ('error' in r) setNote({ text: r.error, bad: true });
          else {
            setNote(null);
            setReady(r.backup);
          }
        }}
      />
      {note && <p className={note.bad ? 'notice' : 'practice__note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </section>
  );
}
