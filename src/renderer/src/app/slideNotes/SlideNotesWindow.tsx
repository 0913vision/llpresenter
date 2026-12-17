import {useEffect, useState, type JSX} from 'react';
import {followLatest} from '@core/common/followLatest';
import type {NotesSnapshot} from '@core/schema/app/slideNotes';
import {ToolWindowHeader} from '@renderer/platform/ToolWindowHeader';
import {afterNotesPaint, useNotesTitleDrag} from './notesTitleDrag';
import {logFailure} from '@renderer/platform/logFailure';
import {SlideNotesCues} from './SlideNotesCues';
import styles from './slideNotes.module.css';

/** The detached operator notes window. */
export function SlideNotesWindow(): JSX.Element {
  const [notes, setNotes] = useState<NotesSnapshot | null>(null);
  const ready = notes !== null;
  const titleDrag = useNotesTitleDrag({
    update: drag => window.llp?.window.dragSlideNotes(drag),
  });
  const dock = (): void => window.llp?.window.dockSlideNotes();
  useEffect(() => {
    if (!ready) return;
    return afterNotesPaint(() => window.llp?.window.slideNotesReady());
  }, [ready]);
  useEffect(() => {
    const api = window.llp?.window;
    if (api === undefined) return;
    return followLatest(
      {read: api.slideNotes, subscribe: api.onSlideNotes},
      {
        apply: setNotes,
        failed: cause =>
          logFailure(window.llp, 'Could not read the slide note', cause),
      },
    );
  }, []);
  return (
    <div className={styles.windowFrame}>
      <ToolWindowHeader
        title="슬라이드 노트"
        closeLabel="노트 창 닫기"
        onClose={dock}
        {...titleDrag}
      />
      <main className={styles.window} aria-label="슬라이드 노트">
        {notes === null ? null : <SlideNotesCues {...notes} />}
      </main>
    </div>
  );
}
