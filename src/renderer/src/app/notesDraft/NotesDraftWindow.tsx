import {useEffect, useState, type JSX} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {NotesSnapshot} from '@core/schema/app/notesDraft';
import {logFailure} from '@renderer/platform/logFailure';
import styles from './notesDraft.module.css';

/** The independent operator window in notes draft A. */
export function NotesDraftWindow(): JSX.Element {
  const [notes, setNotes] = useState<NotesSnapshot>({current: null});
  useEffect(() => {
    const api = window.llp?.window;
    if (api === undefined) return;
    return followLatest(
      {read: api.notesDraft, subscribe: api.onNotesDraft},
      {
        apply: setNotes,
        failed: cause =>
          logFailure(window.llp, 'Could not read the slide note', cause),
      },
    );
  }, []);
  return (
    <main className={styles.window} aria-label="슬라이드 노트">
      <p>{notes.current?.length ? notes.current : '노트 없음'}</p>
    </main>
  );
}
