import {useHistoryRows} from '@renderer/platform/undo/listHistory';
import {contentDeleteHistory} from '@renderer/platform/undo/contentDeleteHistory';
import {renameHistory} from '@renderer/platform/undo/renameHistory';
import {
  useMemo,
  useRef,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type {
  ServiceEntry,
  TemplateEntry,
} from '@core/schema/services/contentDocuments';
import {Button} from '@renderer/ui/buttons/Button';
import {ListGroup, ListRow} from '@renderer/ui/lists/ListRow';
import type {SourceRow} from './useSourceActions';
import {EMPTY_SOURCE, sourceKey} from './useServiceSources';
import styles from './ServiceDialogs.module.css';
import {
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {useReflow} from '@renderer/ui/panels/useReflow';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {shortDate} from '@core/common/shortDate';
import {SOURCE_LABELS, type ServiceSource} from './serviceSource';

function details({
  itemCount,
  savedAt,
}: ServiceEntry | TemplateEntry): readonly string[] {
  const count = itemCount === undefined ? '' : `항목 ${itemCount}개`;
  if (savedAt === undefined) return count === '' ? [] : [count];
  const date = `${shortDate(savedAt, Date.now())} 저장`;
  return [count === '' ? date : `${count}, ${date}`];
}

function sortedByName(
  entries: readonly ServiceEntry[],
): readonly ServiceEntry[] {
  return [...entries].sort((left, right) =>
    left.name.localeCompare(right.name, 'ko'),
  );
}

function templateSource(entry: TemplateEntry): SourceRow['source'] {
  return {kind: 'template', id: entry.id};
}

function serviceSource(entry: ServiceEntry): SourceRow['source'] {
  return {kind: 'service', id: entry.id};
}

// NOTE(0913vision): A right click on a row, or the context menu key while it
// has focus, opens the row's menu; without `onRowMenu` the row stays as is.
function withMenu(
  row: SourceRow,
  onRowMenu: ((event: ContextMenuEvent, row: SourceRow) => void) | undefined,
  children: ReactNode,
): ReactNode {
  if (onRowMenu === undefined) return children;
  return (
    <div
      key={sourceKey(row.source)}
      onContextMenu={event => onRowMenu(event, row)}
      onKeyDown={event => {
        if (takeMenuKey(event)) onRowMenu(event, row);
      }}
    >
      {children}
    </div>
  );
}

/**
 * The sources on the left of the service dialogs: 빈 예배 when `withEmpty`,
 * then the 템플릿 and the 지난 예배 groups, services sorted by name. With `onRetry`,
 * a line under the list says a list couldn't be read and offers 다시 시도;
 * with `onRowMenu`, a right click on a 템플릿 or 예배 순서 row opens its menu.
 */
export function SourceList({
  templates,
  services,
  selected,
  onSelect,
  withEmpty,
  onRetry,
  onRowMenu,
  onHistoryKey,
}: {
  readonly templates: readonly TemplateEntry[];
  readonly services: readonly ServiceEntry[];
  readonly selected: ServiceSource | null;
  readonly onSelect: (source: ServiceSource) => void;
  readonly withEmpty: boolean;
  readonly onRetry?: (() => void) | undefined;
  /** Opens the right-click menu of a 템플릿 or 예배 순서 row. */
  readonly onRowMenu?:
    ((event: ContextMenuEvent, row: SourceRow) => void) | undefined;
  readonly onHistoryKey?:
    ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined;
}): JSX.Element {
  const sorted = useMemo(() => sortedByName(services), [services]);
  const root = useRef<HTMLDivElement>(null);
  useReflow(root, {
    ids: [
      ...(withEmpty ? [sourceKey(EMPTY_SOURCE)] : []),
      ...templates.map(entry => sourceKey(templateSource(entry))),
      ...sorted.map(entry => sourceKey(serviceSource(entry))),
    ],
    selector: '[role="option"][data-value]',
    attribute: 'data-value',
    scope: 'service-sources',
  });
  const sources = useMemo(
    () =>
      new Map(
        [
          EMPTY_SOURCE,
          ...templates.map(templateSource),
          ...services.map(serviceSource),
        ].map(source => [sourceKey(source), source]),
      ),
    [templates, services],
  );
  const history =
    onHistoryKey && window.llp
      ? contentDeleteHistory(window.llp.content, 'services')
      : null;
  const rows = Array.from(sources.keys(), id => ({id}));
  const select = (id: string): void => {
    const source = sources.get(id);
    if (source !== undefined) onSelect(source);
  };
  const choice = selected === null ? null : sourceKey(selected);
  useHistoryRows(history, {rows, selected: choice, select, root});
  useHistoryRows(onHistoryKey ? renameHistory : null, {
    rows,
    selected: choice,
    select,
    root,
  });
  return (
    <div ref={root} style={{display: 'contents'}} onKeyDown={onHistoryKey}>
      <ListBox
        label="시작할 예배"
        selected={selected === null ? undefined : sourceKey(selected)}
        onSelect={value => {
          const source = sources.get(value);
          if (source !== undefined) onSelect(source);
        }}
        inset
      >
        {withEmpty ? (
          <ListRow
            value={sourceKey(EMPTY_SOURCE)}
            icon="plus"
            title={SOURCE_LABELS.empty}
          />
        ) : null}
        {templates.length === 0 ? null : (
          <ListGroup label={SOURCE_LABELS.template}>
            {templates.map(entry =>
              withMenu(
                {
                  source: templateSource(entry),
                  name: entry.name,
                  access: entry.access,
                },
                onRowMenu,
                <ListRow
                  key={entry.id}
                  value={sourceKey(templateSource(entry))}
                  icon="frame"
                  title={entry.name}
                  sub={details(entry)}
                />,
              ),
            )}
          </ListGroup>
        )}
        {sorted.length === 0 ? null : (
          <ListGroup label={SOURCE_LABELS.service}>
            {sorted.map(entry =>
              withMenu(
                {
                  source: serviceSource(entry),
                  name: entry.name,
                  access: entry.access,
                },
                onRowMenu,
                <ListRow
                  key={entry.id}
                  value={sourceKey(serviceSource(entry))}
                  icon="cal"
                  title={entry.name}
                  sub={details(entry)}
                />,
              ),
            )}
          </ListGroup>
        )}
      </ListBox>
      {onRetry === undefined ? null : (
        <div className={styles.retry}>
          <span>목록을 다 읽지 못했습니다.</span>
          <Button variant="ghost" icon="refresh" onClick={onRetry}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}
