import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
} from 'react';
import type {SizeClass} from '@core/schema/app/appConfig';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelTitle,
} from '@renderer/ui/panels/Panel';
import {ResizeGap, type ResizeSession} from '@renderer/ui/panels/ResizeGap';
import type {RowSizeStore} from '@renderer/ui/panels/useRowLayout';
import styles from './PrepNotesLayout.module.css';

const MIN_NOTES_HEIGHT = 108;
const INITIAL_NOTES_HEIGHT = 164;
const MIN_GRID_HEIGHT = 220;
const MAX_PANE_FRACTION = 0.5;

interface NotesLayoutStyle extends CSSProperties {
  readonly '--prep-notes-height': string;
}

/** Local view settings shared by the two slide editors. */
export interface NotesPaneSettings {
  readonly sizeClass: SizeClass;
  readonly store: RowSizeStore;
  readonly collapsed: boolean;
  readonly onCollapsedChange: (collapsed: boolean) => void;
}

/** Notes below the slide editor, with a remembered splitter and visibility. */
export function PrepNotesLayout({
  children,
  notes,
  sizeClass,
  store,
  collapsed,
  onCollapsedChange,
}: NotesPaneSettings & {
  readonly children: ReactNode;
  readonly notes: ReactNode;
}): JSX.Element {
  const layout = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const expanded = !collapsed;
  const [liveHeight, setLiveHeight] = useState<number | null>(null);
  const body = useId();
  const height =
    liveHeight ??
    store.loadRows?.(sizeClass)?.['prep.notes'] ??
    INITIAL_NOTES_HEIGHT;
  const layoutStyle: NotesLayoutStyle = {'--prep-notes-height': `${height}px`};
  const begin = (): ResizeSession | undefined => {
    if (layout.current === null || pane.current === null) return undefined;
    const start = pane.current.clientHeight;
    const limit = Math.max(
      1,
      Math.min(
        layout.current.clientHeight - MIN_GRID_HEIGHT,
        layout.current.clientHeight * MAX_PANE_FRACTION,
      ),
    );
    const minimum = Math.min(limit, MIN_NOTES_HEIGHT);
    let next = start;
    return {
      move: delta => {
        next = Math.min(limit, Math.max(minimum, start - delta));
        setLiveHeight(next);
      },
      end: () => {
        if (next !== start) {
          store.saveRows?.(sizeClass, {'prep.notes': Math.round(next)});
        }
        setLiveHeight(null);
      },
    };
  };
  return (
    <div
      ref={layout}
      className={styles.layout}
      data-notes-pane-expanded={expanded || undefined}
      style={layoutStyle}
    >
      <div className={styles.editor}>{children}</div>
      {expanded ? (
        <ResizeGap axis="row" name="prep.notes" begin={begin} />
      ) : null}
      <div ref={pane} className={styles.pane}>
        <Panel label="노트">
          <PanelHeader>
            <PanelTitle title="노트" />
            <PanelActions>
              <IconButton
                icon={expanded ? 'up' : 'down'}
                label={expanded ? '노트 접기' : '노트 펼치기'}
                aria-expanded={expanded}
                aria-controls={expanded ? body : undefined}
                onClick={() => onCollapsedChange(expanded)}
              />
            </PanelActions>
          </PanelHeader>
          {expanded ? (
            <PanelBody className={styles.body}>
              <div id={body} className={styles.field}>
                {notes}
              </div>
            </PanelBody>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
