import {useLayoutEffect, type JSX} from 'react';
import {ToolWindowHeader} from '@renderer/platform/ToolWindowHeader';
import {afterNotesPaint, useNotesTitleDrag} from './notesTitleDrag';
import {waitForNotesStyles} from './notesDocument';
import {useSlideNotes} from './slideNotesContext';
import {SlideNotesCues} from './SlideNotesCues';
import styles from './slideNotes.module.css';

/** The detached operator notes window. */
export function SlideNotesWindow({
  child,
  pinned,
}: {
  readonly child: Window;
  readonly pinned: boolean | null;
}): JSX.Element {
  const notes = useSlideNotes();
  const titleDrag = useNotesTitleDrag({
    update: drag => window.llp?.window.dragSlideNotes(drag),
  });
  const dock = (): void => window.llp?.window.dockSlideNotes();
  useLayoutEffect(() => {
    let cancelPaint: (() => void) | undefined;
    const stop = waitForNotesStyles(child, () => {
      cancelPaint = afterNotesPaint(
        () => window.llp?.window.slideNotesReady(),
        child,
      );
    });
    return () => {
      stop();
      cancelPaint?.();
    };
  }, [child]);
  return (
    <div className={styles.windowFrame}>
      <ToolWindowHeader
        title="슬라이드 노트"
        closeLabel="노트 창 닫기"
        onClose={dock}
        pin={{
          value: pinned,
          set: value => {
            window.llp?.window.setSlideNotesPin(value);
          },
        }}
        {...titleDrag}
      />
      <main className={styles.window} aria-label="슬라이드 노트">
        <SlideNotesCues {...notes} />
      </main>
    </div>
  );
}
