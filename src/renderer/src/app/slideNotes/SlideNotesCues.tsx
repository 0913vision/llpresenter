import type {JSX} from 'react';
import type {NotesSnapshot} from '@core/schema/app/slideNotes';
import {PanelBody} from '@renderer/ui/panels/Panel';
import styles from './slideNotes.module.css';

/** Displays the same current and next cues in either operator surface. */
export function SlideNotesCues({current, next}: NotesSnapshot): JSX.Element {
  return (
    <>
      <p>{current?.length ? current : '노트 없음'}</p>
      {next ? (
        <div className={styles.next}>
          <span>다음 슬라이드</span>
          <p>{next}</p>
        </div>
      ) : null}
    </>
  );
}

/** The sidebar's scrolling cue body, also used to size the docking overlay. */
export function SlideNotesPanelBody(notes: NotesSnapshot): JSX.Element {
  return (
    <PanelBody className={styles.cues}>
      <SlideNotesCues {...notes} />
    </PanelBody>
  );
}
