import {useEffect, useId, type JSX, type PointerEventHandler} from 'react';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {
  Panel,
  PanelActions,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import {useSlideNotes} from './slideNotesContext';
import {SlideNotesPanelBody} from './SlideNotesCues';
import {afterNotesPaint} from './notesTitleDrag';
import styles from './slideNotes.module.css';

/** The docked and collapsible 진행 notes panel. */
export function SlideNotesPanel({
  expanded,
  onToggle,
  onPointerDown,
}: {
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onPointerDown: PointerEventHandler<HTMLDivElement>;
}): JSX.Element {
  const bodyId = useId();
  const {current, next} = useSlideNotes();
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
          onPointerDown={onPointerDown}
        >
          <PanelTitle title="노트" />
        </div>
        <PanelActions>
          <IconButton
            icon={expanded ? 'up' : 'down'}
            label={expanded ? '노트 접기' : '노트 펼치기'}
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={onToggle}
          />
        </PanelActions>
      </PanelHeader>
      <div id={bodyId} hidden={!expanded}>
        <SlideNotesPanelBody current={current} next={next} />
      </div>
    </Panel>
  );
}
