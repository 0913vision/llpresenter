import {useId, useState, type JSX} from 'react';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import {useLiveNotes} from './liveNotes';
import styles from './notesDraft.module.css';

/** The collapsible 진행 panel in notes draft B. */
export function NotesDraftPanel(): JSX.Element {
  const [expanded, setExpanded] = useState(true);
  const bodyId = useId();
  const {current, next} = useLiveNotes();
  return (
    <Panel label="노트" className={styles.panel}>
      <PanelHeader>
        <PanelTitle title="노트" />
        <PanelActions>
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
        <PanelBody className={styles.cues}>
          <p>{current?.length ? current : '노트 없음'}</p>
          {next ? (
            <div className={styles.next}>
              <span>다음 슬라이드</span>
              <p>{next}</p>
            </div>
          ) : null}
        </PanelBody>
      </div>
    </Panel>
  );
}
