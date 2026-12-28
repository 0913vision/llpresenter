import {settle} from '@renderer/platform/settle';
import {deleteNotice} from '@renderer/ui/popups/deleteNotice';
import {
  trashedNotice,
  warningNotice,
  type Notice,
} from '@renderer/ui/popups/notices';
import {undoReason, undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {focusHistorySurface} from '@renderer/ui/lists/selection/focusHistorySurface';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {sourceMenuEntries} from './sourceMenuEntries';
import {useRef, useState, type KeyboardEvent, type ReactNode} from 'react';
import type {LlpApi} from '@contracts/ipc/api';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {contentDeleteHistory} from '@renderer/platform/undo/contentDeleteHistory';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {historyKey} from '@renderer/ui/lists/selection/historyKey';
import {Menu} from '@renderer/ui/menus/Menu';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {editApplied, renameService, renameTemplate} from './serviceEdits';
import {
  contextMenuAnchor,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {useAlive} from '@renderer/ui/useAlive';
import {useShow} from '@renderer/session/show/showStore';
import type {ServiceSource} from './serviceSource';
import {RENAME_FAILED} from '@renderer/session/service/serviceProblem';
import {NAME_LIMIT} from '@core/schema/common/primitives';

type NamedSource = Exclude<ServiceSource, {readonly kind: 'empty'}>;

/** A 템플릿 or 예배 순서 row the operator right-clicked, with its list name. */
export interface SourceRow {
  readonly source: NamedSource;
  readonly name: string;
  readonly access: ServiceEntry['access'];
  readonly focusAfterDelete?: (kind: 'undo' | 'redo') => void;
}

type SourceActionsApi = Pick<
  LlpApi,
  'content' | 'services' | 'templates' | 'log'
>;

const problemTitles = {
  rename: RENAME_FAILED,
  delete: '항목을 삭제하지 못했습니다.',
} as const;

function kindName(source: NamedSource): string {
  return source.kind === 'template' ? '템플릿' : '예배';
}

function renameSource(
  api: SourceActionsApi,
  {source, name}: Pick<SourceRow, 'source' | 'name'>,
): Promise<boolean> {
  return source.kind === 'template'
    ? renameTemplate(api, source.id, name)
    : renameService(api, source.id, name);
}

async function deleteSource(
  api: SourceActionsApi,
  source: NamedSource,
): Promise<boolean | 'no-undo'> {
  const result = await settle(api, 'Could not delete a service source', () =>
    api.content.edit(
      source.kind === 'template'
        ? {type: 'template.delete', templateId: source.id}
        : {type: 'service.delete', serviceId: source.id},
    ),
  );
  if (result?.ok && result.value.noUndo) return 'no-undo';
  return result !== undefined && editApplied(result);
}

/**
 * The right-click menu of the 템플릿 and 예배 순서 rows in the service dialogs:
 * 이름 바꾸기 and 삭제, with their dialogs. The open 예배 순서 can't be deleted.
 * `overlays` renders the menu and the dialog that is open.
 */
export function useSourceActions({
  onProblem,
}: {
  readonly onProblem: (notice: Notice) => void;
}): {
  readonly openMenu: (event: ContextMenuEvent, row: SourceRow) => void;
  readonly overlays: ReactNode;
  readonly confirmDelete: (row: SourceRow) => void;
  readonly deleteFromKey: (
    event: KeyboardEvent<HTMLDivElement>,
    row: SourceRow,
  ) => void;
  readonly onHistoryKey: (event: KeyboardEvent<HTMLDivElement>) => void;
} {
  const api = window.llp;
  const currentId = useShow(view => view.serviceId);
  const [menu, setMenu] = useState<{
    readonly row: SourceRow;
    readonly anchor: MenuAnchor;
  } | null>(null);
  const [dialog, setDialog] = useState<{
    readonly kind: 'rename';
    readonly row: SourceRow;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLElement>(null);
  const history = api ? contentDeleteHistory(api.content, 'services') : null;
  const renameAfterMenu = useMenuHandoff<SourceRow>(menu !== null, row =>
    setDialog({kind: 'rename', row}),
  );
  const alive = useAlive();

  const run = (
    action: keyof typeof problemTitles,
    work: (api: SourceActionsApi) => Promise<boolean>,
  ): Promise<boolean> => {
    if (api === undefined || busy) return Promise.resolve(false);
    setBusy(true);
    return pendingWritesOf(api)
      .run({write: () => work(api), refused: false, sent: done => done})
      .then(done => {
        if (!alive.current) return false;
        setBusy(false);
        if (done) {
          setDialog(null);
          return true;
        }
        onProblem(
          warningNotice(`source-actions:${action}`, problemTitles[action]),
        );
        return false;
      })
      .catch((cause: unknown) => {
        console.error('Failed to finish a service source action:', cause);
        if (alive.current) setBusy(false);
        return false;
      });
  };

  // NOTE(0913vision): The rename and delete dialogs stay until their edit
  // answers, so its result is never dropped.
  const closeDialog = (): void => {
    if (!busy) setDialog(null);
  };
  const openMenu = (event: ContextMenuEvent, row: SourceRow): void => {
    event.preventDefault();
    root.current = event.currentTarget.closest<HTMLElement>('[role="listbox"]');
    setMenu({row, anchor: contextMenuAnchor(event)});
  };
  const isOpen = (row: SourceRow): boolean =>
    row.source.kind === 'service' && row.source.id === currentId;
  const remove = (row: SourceRow): void => {
    deleteSelection(
      1,
      () => !busy && row.access === 'editable' && !isOpen(row),
      () => {
        const current = historyFocusRequest();
        focusHistorySurface(root.current);
        let recorded = false;
        const removal = run('delete', async next => {
          const done = await deleteSource(next, row.source);
          if (done && current()) row.focusAfterDelete?.('redo');
          if (done === 'no-undo') {
            onProblem(trashedNotice(row.source.id, row.name));
            return true;
          }
          if (done) {
            const {kind, id} = row.source;
            history?.record(kind, id, row.focusAfterDelete);
            recorded = history !== null;
            onProblem(
              deleteNotice(
                {key: `source-actions:deleted:${kind}:${id}`, name: row.name},
                () => restore(row),
                close => {
                  const restored = (
                    entries: ReadonlyArray<{readonly id: string}>,
                  ): void => {
                    if (entries.some(entry => entry.id === id)) close();
                  };
                  return kind === 'template'
                    ? next.templates.subscribeList(restored)
                    : next.services.subscribeList(restored);
                },
              ),
            );
          }
          return done;
        });
        undoTimeline.trackDelete(removal.then(() => recorded));
      },
    );
  };
  /** The 되돌리기 of a deleted row's notice: brings that row back. */
  const restore = (row: SourceRow): void => {
    if (history === null) return;
    // NOTE(0913vision): The notice closes before its action runs. Keep focus
    // in the dialog while main brings the row back.
    if (root.current?.isConnected && !root.current.closest('[inert]')) {
      focusHistorySurface(root.current);
    }
    history
      .restore(row.source.kind, row.source.id)
      .then(done => {
        if (!done) {
          onProblem(
            warningNotice(
              `source-actions:restore:${row.source.id}`,
              '변경을 되돌리지 못했습니다.',
              [row.name],
            ),
          );
        }
      })
      .catch((cause: unknown) =>
        console.error('Could not bring back a deleted service source:', cause),
      );
  };
  const deleteAfterMenu = useMenuHandoff<SourceRow>(menu !== null, remove);

  const overlays = (
    <>
      {menu === null ? null : (
        <Menu
          context
          label={`${menu.row.name} ${kindName(menu.row.source)}`}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={sourceMenuEntries({
            readOnly: menu.row.access === 'readOnly',
            open: isOpen(menu.row),
            onRename: () => {
              setMenu(null);
              renameAfterMenu(menu.row);
            },
            onDelete: () => {
              setMenu(null);
              deleteAfterMenu(menu.row);
            },
          })}
        />
      )}
      {dialog?.kind === 'rename' ? (
        <RenameDialog
          name={dialog.row.name}
          title={
            dialog.row.source.kind === 'template'
              ? '템플릿 이름 바꾸기'
              : '예배 이름 바꾸기'
          }
          locked={busy}
          rename={{
            maxLength: NAME_LIMIT,
            onCommit: name =>
              run('rename', next =>
                renameSource(next, {source: dialog.row.source, name}),
              ),
            onClose: closeDialog,
          }}
        />
      ) : null}
    </>
  );
  return {
    openMenu,
    overlays,
    confirmDelete: remove,
    deleteFromKey: (event, row) => {
      root.current =
        event.currentTarget.closest<HTMLElement>('[role="listbox"]');
      remove(row);
    },
    onHistoryKey: event => {
      const kind = historyKey(event);
      if (kind === null || undoReason(kind) !== undefined) return;
      event.preventDefault();
      event.stopPropagation();
      undoTimeline
        .replay(kind, onProblem)
        .catch((cause: unknown) =>
          console.error('Could not restore a service source:', cause),
        );
    },
  };
}
