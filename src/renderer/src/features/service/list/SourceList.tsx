import {
  cancelHistoryFocus,
  historyFocusRequest,
} from '@renderer/platform/undo/historyFocus';
import {
  useHistoryFocus,
  useHistoryRows,
} from '@renderer/platform/undo/listHistory';
import {rowAfterDeletion} from '@renderer/ui/lists/selection/rowAfterDeletion';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {isComposing} from '@renderer/ui/fields/ime';
import {renameHistory} from '@renderer/platform/undo/renameHistory';
import {
  useLayoutEffect,
  useState,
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
  {onRowMenu, onDelete}: Pick<SourceListProps, 'onRowMenu' | 'onDelete'>,
  children: ReactNode,
): ReactNode {
  if (onRowMenu === undefined) return children;
  return (
    <div
      key={sourceKey(row.source)}
      onContextMenu={event => onRowMenu(event, row)}
      onKeyDown={event => {
        if (takeMenuKey(event)) onRowMenu(event, row);
        if (
          onDelete &&
          event.key === 'Delete' &&
          !hasModifier(event) &&
          !isComposing(event) &&
          !event.defaultPrevented
        ) {
          event.preventDefault();
          onDelete(event, row);
        }
      }}
    >
      {children}
    </div>
  );
}

interface SourceListProps {
  readonly templates: readonly TemplateEntry[];
  readonly services: readonly ServiceEntry[];
  readonly selected: ServiceSource | null;
  readonly onSelect: (source: ServiceSource) => void;
  readonly withEmpty: boolean;
  readonly onRetry?: (() => void) | undefined;
  readonly renameFor?: (
    source: SourceRow['source'],
  ) => import('@renderer/ui/fields/renameContract').RenameContract | undefined;
  /** Opens the right-click menu of a 템플릿 or 예배 순서 row. */
  readonly onRowMenu?:
    ((event: ContextMenuEvent, row: SourceRow) => void) | undefined;
  readonly onDelete?:
    | ((event: KeyboardEvent<HTMLDivElement>, row: SourceRow) => void)
    | undefined;
  readonly onHistoryKey?:
    ((event: KeyboardEvent<HTMLDivElement>) => void) | undefined;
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
  renameFor,
  onHistoryKey,
  onDelete,
}: SourceListProps): JSX.Element {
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
          ...(withEmpty ? [EMPTY_SOURCE] : []),
          ...templates.map(templateSource),
          ...sorted.map(serviceSource),
        ].map(source => [sourceKey(source), source]),
      ),
    [templates, sorted, withEmpty],
  );
  const rows = Array.from(sources.keys(), id => ({id}));
  const select = (id: string): void => {
    const source = sources.get(id);
    if (source !== undefined) onSelect(source);
  };
  const choice = selected === null ? null : sourceKey(selected);
  const focusRow = useHistoryFocus(root);
  const previousSources = useRef(sources);
  const [request, setRequest] = useState<{
    readonly id: string;
    readonly before: typeof rows;
    readonly current: () => boolean;
    readonly kind: 'undo' | 'redo';
  } | null>(null);
  const handled = useRef<typeof request>(null);
  const sourceRow = (
    source: SourceRow['source'],
    entry: TemplateEntry | ServiceEntry,
  ): SourceRow => ({
    source,
    name: entry.name,
    access: entry.access,
    focusAfterDelete: kind =>
      setRequest({
        id: sourceKey(source),
        before: rows,
        kind,
        current: historyFocusRequest(),
      }),
  });
  // NOTE(0913vision): Main can publish the list before or after the edit answers. Wait for
  // the matching change before choosing a row in the displayed order.
  useLayoutEffect(() => {
    const previous = previousSources.current;
    previousSources.current = sources;
    if (request !== null && !request.current()) handled.current = request;
    if (root.current?.closest('[inert]')) return;
    if (
      document.activeElement === document.body &&
      ((request !== null && request !== handled.current) ||
        previous.size > sources.size)
    ) {
      focusHistorySurface(
        root.current?.querySelector<HTMLElement>('[role="listbox"]') ?? null,
      );
    }
    if (
      request === null ||
      request === handled.current ||
      sources.has(request.id) !== (request.kind === 'undo')
    ) {
      return;
    }
    const id =
      request.kind === 'undo'
        ? request.id
        : rowAfterDeletion(request.before, [request.id], rows);
    // NOTE(0913vision): A newly mounted option needs its tab stop before
    // Chromium can focus it. Wait for ListBox to apply the selection.
    if (id !== undefined && choice !== id) {
      select(id);
      return;
    }
    handled.current = request;
    if (id !== undefined) focusRow(id);
  });

  useHistoryRows(onRowMenu ? renameHistory : null, {
    rows,
    selected: choice,
    select,
    root,
  });
  return (
    <div ref={root} style={{display: 'contents'}} onKeyDown={onHistoryKey}>
      <ListBox
        focusableWhenEmpty={onRowMenu !== undefined}
        label="시작할 예배"
        selected={selected === null ? undefined : sourceKey(selected)}
        onSelect={value => {
          cancelHistoryFocus();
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
                sourceRow(templateSource(entry), entry),
                {onRowMenu, onDelete},
                <ListRow
                  key={entry.id}
                  rename={renameFor?.(templateSource(entry))}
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
                sourceRow(serviceSource(entry), entry),
                {onRowMenu, onDelete},
                <ListRow
                  key={entry.id}
                  rename={renameFor?.(serviceSource(entry))}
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
          <span>목록을 모두 읽을 수 없습니다.</span>
          <Button variant="ghost" icon="refresh" onClick={onRetry}>
            다시 시도
          </Button>
        </div>
      )}
    </div>
  );
}
