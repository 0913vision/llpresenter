import {
  useHistoryRows,
  useHistoryFocus,
} from '@renderer/platform/undo/listHistory';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import {optionValueAt} from '@renderer/ui/lists/optionValue';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {limitReason} from '@core/common/limitReason';
import {
  openMenuFromKey,
  pointerMenuAnchor,
} from '@renderer/ui/menus/contextMenu';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {ListDragGhost, ListGroup, ListRow} from '@renderer/ui/lists/ListRow';
import {StatusDot} from '@renderer/ui/tiles/StatusMarks';
import {type Screen, SCREEN_KIND_ORDER} from '@core/schema/screens/screens';
import {KIND_NAMES, screenGroups, type ScreenRow} from '@core/screens';
import {sendLive, useOutputs} from '@renderer/session/live';
import type {Notice} from '@renderer/ui/popups/notices';
import {MAX_TARGET_SCREENS} from '@core/schema/live/overlayState';
import {useScreenCreation} from './useScreenCreation';
import {ScreenGroupActions} from './ScreenGroupActions';
import {selectedScreenIn, useScreensSelection} from '../selection';
import {useOutputStatuses} from '../useOutputStatuses';
import {useSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import {SCREEN_DRAG_MIME} from '../screenDrag';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import styles from './ScreenList.module.css';
import {useDragClickGuard} from '@renderer/ui/lists/drag/useDragClickGuard';
import {useScreenRowActions} from './useScreenRowActions';
import {useScreenListWindow} from './useScreenListWindow';
import {useMonitors} from '../useMonitors';
import {settingsDeleteHistory} from '@renderer/platform/undo/settingsDeleteHistory';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {useReflow} from '@renderer/ui/panels/useReflow';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {ListBox} from '@renderer/ui/lists/ListBox';

const LIST_LABEL = '화면';
const LOAD_TITLE = '화면';
const noScreens: readonly Screen[] = [];

function RowView({
  row,
  canDrag,
  rename,
  onMenu,
  onKey,
}: {
  readonly row: ScreenRow;
  readonly canDrag: boolean;
  readonly rename: RenameContract | undefined;
  readonly onKey: (id: string, event: KeyboardEvent) => void;
  readonly onMenu: (id: string, anchor: MenuAnchor) => void;
}): JSX.Element {
  const ghost = useRef<HTMLDivElement>(null);
  return (
    <div
      draggable={canDrag && rename === undefined}
      onContextMenu={event => {
        event.preventDefault();
        onMenu(row.id, pointerMenuAnchor(event));
      }}
      onKeyDownCapture={event => onKey(row.id, event)}
      onKeyDown={event => {
        openMenuFromKey(event, anchor => onMenu(row.id, anchor));
      }}
      onDragStart={event => {
        if (!canDrag || rename !== undefined) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(SCREEN_DRAG_MIME, row.id);
        if (ghost.current !== null) {
          event.dataTransfer.setDragImage(ghost.current, 0, 0);
        }
      }}
    >
      <div ref={ghost} className={styles.ghost} aria-hidden="true">
        <ListDragGhost icon={row.icon} title={row.name} />
      </div>
      <ListRow
        value={row.id}
        title={row.name}
        rename={rename}
        icon={row.icon}
        meta={row.target}
        reason={row.problem}
        end={
          row.health === 'none' ? undefined : (
            <StatusDot tone={row.health === 'ok' ? 'ok' : 'warning'} />
          )
        }
      />
    </div>
  );
}

/**
 * The 화면 list: the 회중 and 무대 groups, each row with its target and a
 * health dot. Selecting a row selects that screen for the editors beside it.
 */
export function ScreenList({
  onProblem,
  undoRoot,
}: {
  readonly undoRoot?: RefObject<HTMLElement | null>;
  readonly onProblem?: ((notice: Notice) => void) | undefined;
}): JSX.Element {
  const document = useSettingsDocument('screens', LOAD_TITLE, onProblem);
  const create = useScreenCreation(document, onProblem, screenId =>
    sendLive({type: 'output.set', screenId, on: true}),
  );
  const listRoot = useRef<HTMLDivElement>(null);
  const history = useMemo(
    () => (window.llp ? settingsDeleteHistory(window.llp, 'screens') : null),
    [],
  );
  useUndoKeys(undoRoot ?? listRoot, onProblem);
  const focusRow = useHistoryFocus(listRoot);
  const request = useScreensSelection(view => view.focusRequest);
  const handled = useRef(request);
  useLayoutEffect(() => {
    if (
      request !== handled.current &&
      request?.id != null &&
      request.current()
    ) {
      focusRow(request.id);
    }
    handled.current = request;
  }, [request, focusRow]);
  const click = useDragClickGuard();
  const statuses = useOutputStatuses();
  const outputs = useOutputs();
  const monitors = useMonitors();
  const selection = useScreensSelection(view => view.selection);
  const select = useScreensSelection(view => view.select);
  const screens = document?.value.screens ?? noScreens;
  useReflow(listRoot, {
    ids: screens.map(screen => screen.id),
    selector: '[role="option"][data-value]',
    attribute: 'data-value',
    scope: 'screens',
  });
  const groups = useMemo(
    () => screenGroups(screens, {statuses, outputs, monitors}),
    [screens, statuses, outputs, monitors],
  );
  const selected = selectedScreenIn(selection, screens)?.id;
  const sections = useMemo(
    () =>
      SCREEN_KIND_ORDER.map(kind => ({
        kind,
        label: KIND_NAMES[kind],
        rows: groups[kind],
      })),
    [groups],
  );
  const actions = useScreenRowActions(document, onProblem, {
    history,
    rows: sections.flatMap(section => section.rows),
  });
  const {restoreRemovedRow} = actions;
  const [focusedId, setFocusedId] = useState<string | null>(null);
  useLayoutEffect(() => {
    const owner = listRoot.current?.ownerDocument;
    if (
      focusedId !== null &&
      selected !== undefined &&
      !screens.some(screen => screen.id === focusedId) &&
      owner?.activeElement === owner?.body
    ) {
      focusHistorySurface(listRoot.current);
      restoreRemovedRow(focusedId, selected);
    }
  }, [focusedId, selected, screens, restoreRemovedRow]);
  useHistoryRows(history, {
    rows: screens,
    selected,
    root: listRoot,
    restoreFocus: useScreensSelection.getState().selectAndFocus,
  });
  const selectScreen = useCallback((id: string) => select(id), [select]);
  const windowed = useScreenListWindow({
    root: listRoot,
    sections,
    selected,
    select: selectScreen,
  });
  const creationReason =
    document === null
      ? '설정을 불러오는 중'
      : document.access !== 'editable'
        ? NEWER_FILE_REASON
        : screens.length >= MAX_TARGET_SCREENS
          ? limitReason('화면', MAX_TARGET_SCREENS)
          : undefined;
  const groupOutputs = (kind: Screen['kind']) =>
    screens.filter(screen => screen.kind === kind);
  return (
    <div
      {...click.props}
      ref={listRoot}
      onKeyDownCapture={windowed.navigate}
      onFocusCapture={event => {
        setFocusedId(optionValueAt(event.target) ?? null);
      }}
      onBlurCapture={event => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocusedId(null);
        }
      }}
    >
      {document === null ? (
        <DelayedBusyMark label="설정을 불러오는 중" />
      ) : null}
      <ListBox
        label={LIST_LABEL}
        selected={selected}
        onSelect={id => select(id)}
      >
        {sections.map(section => {
          const outputsInGroup = groupOutputs(section.kind);
          const range = windowed.ranges[section.kind];
          const rows: ReactNode[] = [];
          let nextIndex = 0;
          section.rows.forEach((row, index) => {
            if (
              (index < range.start || index >= range.end) &&
              row.id !== focusedId
            ) {
              return;
            }
            if (index > nextIndex) {
              rows.push(
                <div
                  key={`gap:${index}`}
                  aria-hidden="true"
                  style={{
                    height: `calc(var(--size-row) * ${index - nextIndex})`,
                  }}
                />,
              );
            }
            rows.push(
              <RowView
                key={`row:${row.id}`}
                row={row}
                canDrag={document?.access === 'editable'}
                rename={actions.renameFor(row.id)}
                onMenu={actions.open}
                onKey={actions.onKey}
              />,
            );
            nextIndex = index + 1;
          });
          if (nextIndex < section.rows.length) {
            rows.push(
              <div
                key="gap:end"
                aria-hidden="true"
                style={{
                  height: `calc(var(--size-row) * ${section.rows.length - nextIndex})`,
                }}
              />,
            );
          }
          return (
            <ListGroup
              key={section.label}
              label={section.label}
              actions={
                <ScreenGroupActions
                  screens={screens}
                  kind={section.kind}
                  monitors={monitors}
                  label={section.label}
                  reason={creationReason}
                  outputReason={
                    outputsInGroup.length === 0 ? '화면 없음' : undefined
                  }
                  on={outputsInGroup.some(
                    screen => outputs[screen.id] === true,
                  )}
                  add={(kind, method, monitor) =>
                    create(kind, method, {
                      monitor,
                      groupOn: outputsInGroup.some(
                        screen => outputs[screen.id] === true,
                      ),
                    })
                  }
                  toggle={on =>
                    sendLive({
                      type: 'live.batch',
                      commands: outputsInGroup.map(screen => ({
                        type: 'output.set',
                        screenId: screen.id,
                        on,
                      })),
                    })
                  }
                />
              }
            >
              {section.rows.length === 0 ? (
                <div className={styles.empty}>화면 없음</div>
              ) : null}
              <div ref={element => windowed.setAnchor(section.kind, element)}>
                {rows}
              </div>
            </ListGroup>
          );
        })}
      </ListBox>
      {actions.overlays}
    </div>
  );
}
