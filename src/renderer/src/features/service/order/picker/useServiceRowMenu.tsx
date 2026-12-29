import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {useState} from 'react';
import type {ServiceEntry} from '@core/schema/services/contentDocuments';
import {pendingWritesOf} from '@renderer/platform/documents/pendingWrites';
import {
  duplicateService,
  renameService,
} from '@renderer/features/service/list/serviceEdits';
import {useSourceActions} from '@renderer/features/service/list/useSourceActions';
import {useSaveTemplate} from '@renderer/features/service/list/useSaveTemplate';
import {TemplateSaveDialogs} from '@renderer/features/service/list/TemplateSaveDialogs';
import {Menu} from '@renderer/ui/menus/Menu';
import {serviceRowMenuEntries} from './serviceRowMenu';
import {useAlive} from '@renderer/ui/useAlive';
import {useShow} from '@renderer/session/show/showStore';
import {type MenuAnchor} from '@renderer/ui/menus/menuModel';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {RENAME_FAILED} from '@renderer/session/service/serviceProblem';
import {NAME_LIMIT} from '@core/schema/common/primitives';

/**
 * Opens the context menu of a service row of the picker and runs its actions,
 * reporting failures with `onProblem`.
 */
export function useServiceRowMenu(
  onProblem: (notice: Notice) => void,
  {
    close: closePicker,
    mark,
    select,
  }: {
    readonly close: () => void;
    readonly mark: (id: ServiceEntry['id']) => void;
    readonly select: (entry: ServiceEntry) => void;
  },
) {
  const currentId = useShow(view => view.serviceId);
  const [menu, setMenu] = useState<{
    entry: ServiceEntry;
    anchor: MenuAnchor;
  } | null>(null);
  const [renaming, setRenaming] = useState<ServiceEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useAlive();
  const sources = useSourceActions({onProblem});
  const saver = useSaveTemplate({onProblem});
  const renameAfterMenu = useMenuHandoff(menu !== null, setRenaming);
  const commit = async (
    entry: ServiceEntry,
    value: string,
  ): Promise<boolean> => {
    const api = window.llp;
    const name = value.trim();
    if (!api || busy || !name) return false;
    setBusy(true);
    return pendingWritesOf(api)
      .run({
        write: () => renameService(api, entry.id, name),
        refused: false,
        sent: done => done,
      })
      .then(done => {
        if (alive.current && done) mark(entry.id);
        if (alive.current && !done) {
          onProblem(warningNotice('service-row:rename', RENAME_FAILED));
        }
        return done;
      })
      .catch((cause: unknown) => {
        console.error('Could not finish renaming a service:', cause);
        return false;
      })
      .finally(() => {
        if (alive.current) setBusy(false);
      });
  };
  const copy = (entry: ServiceEntry): void => {
    const api = window.llp;
    if (!api || busy) return;
    setBusy(true);
    pendingWritesOf(api)
      .run({
        write: () => duplicateService(api, entry.id),
        refused: null,
        sent: id => id !== null,
      })
      .then(id => {
        if (!alive.current) return;
        mark(id ?? entry.id);
        if (id === null) {
          onProblem(
            warningNotice(
              'service-row:duplicate',
              '예배를 복제할 수 없습니다.',
            ),
          );
        }
      })
      .catch((cause: unknown) => {
        if (alive.current) mark(entry.id);
        console.error('Could not copy a service:', cause);
      })
      .finally(() => {
        if (alive.current) setBusy(false);
      });
  };
  const renameFor = (entry: ServiceEntry): RenameContract | undefined =>
    renaming?.id !== entry.id
      ? undefined
      : {
          maxLength: NAME_LIMIT,
          onCommit: name => commit(entry, name),
          onClose: () => setRenaming(null),
        };
  const overlays = (
    <>
      {menu ? (
        <Menu
          context
          label="예배 메뉴"
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={serviceRowMenuEntries({
            entry: menu.entry,
            activate: () => select(menu.entry),
            currentId,
            busy: busy || saver.busy,
            rename: () => renameAfterMenu(menu.entry),
            save: () => {
              closePicker();
              saver.saveService(menu.entry);
            },
            duplicate: () => {
              copy(menu.entry);
            },
            remove: () => {
              closePicker();
              sources.confirmDelete({
                source: {kind: 'service', id: menu.entry.id},
                name: menu.entry.name,
                access: menu.entry.access,
              });
            },
          })}
        />
      ) : null}
      {sources.overlays}
      <TemplateSaveDialogs saver={saver} />
    </>
  );
  return {
    overlays,
    renameFor,
    openMenu: (entry: ServiceEntry, anchor: MenuAnchor): void =>
      setMenu({entry, anchor}),
    cancelRename: (): void => {
      renameAfterMenu(null);
      setRenaming(null);
      setMenu(null);
    },
  };
}
