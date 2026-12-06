import {useEffect, useId, useState, type JSX} from 'react';
import {inNotesZone, isNotesDrag} from '@core/app';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {
  Panel,
  PanelActions,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import {useSlideNotes} from './slideNotesContext';
import {SlideNotesPanelBody} from './SlideNotesCues';
import {NOTES_SIDEBAR, notesSidebarZone} from './NotesDockTarget';
import {afterNotesPaint, useNotesTitleDrag} from './notesTitleDrag';
import styles from './slideNotes.module.css';

/** The docked and collapsible 진행 notes panel. */
export function SlideNotesPanel(): JSX.Element {
  const [expanded, setExpanded] = useState(true);
  const bodyId = useId();
  const {current, next} = useSlideNotes();
  const titleDrag = useNotesTitleDrag(({phase, point}, start, event) => {
    if (phase !== 'drop' || !isNotesDrag(start, point)) return;
    const zone = notesSidebarZone(event.currentTarget.closest(NOTES_SIDEBAR));
    if (
      zone !== null &&
      !inNotesZone(zone, {x: event.clientX, y: event.clientY})
    ) {
      window.llp?.window.tearOffSlideNotes(point);
    }
  });
  useEffect(
    () => afterNotesPaint(() => window.llp?.window.slideNotesDockedReady()),
    [],
  );
  return (
    <Panel label="노트">
      <PanelHeader>
        <div
          className={styles.dragTitle}
          data-notes-drag-title="docked"
          {...titleDrag}
          onDoubleClick={() => window.llp?.window.openSlideNotes()}
        >
          <PanelTitle title="노트" />
        </div>
        <PanelActions>
          <Button
            variant="ghost"
            onClick={() => window.llp?.window.openSlideNotes()}
          >
            따로 띄우기
          </Button>
          <IconButton
            icon={expanded ? 'up' : 'down'}
            label={expanded ? '노트 접기' : '노트 펼치기'}
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded(value => !value)}
          />
        </PanelActions>
      </PanelHeader>
      <div id={bodyId} hidden={!expanded}>
        <SlideNotesPanelBody current={current} next={next} />
      </div>
    </Panel>
  );
}
