import {useState} from 'react';
import type {ServiceRow} from '@core/presentation';
import {createServiceItemId} from '@core/schema/common/ids';
import {SERVICE_LIMITS} from '@core/schema/services/service';
import {useHeaderRename} from '@renderer/session/service/headerRename';
import type {OpenServiceResult} from '@renderer/session/service/openService';
import {renameItem as renameOrderItem} from '@renderer/session/service/serviceOrderEdits';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {isNamed} from '../orderRows';
import type {RenameContract} from '@renderer/ui/fields/renameContract';

/**
 * The row of the 예배 순서 whose name is being typed in place: chosen from
 * its menu, or a new header asked for from the title row.
 */
export function useOrderRename({
  rows,
  serviceId,
  editable,
  menuOpen,
  save,
}: {
  readonly rows: readonly ServiceRow[];
  readonly serviceId: string | null;
  readonly editable: boolean;
  /** The menu that asks for a rename is open, so the rename waits for it to close. */
  readonly menuOpen: boolean;
  readonly save: (write: () => Promise<OpenServiceResult>) => Promise<boolean>;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const requested = useHeaderRename(state => state.requested);
  const clearRequest = useHeaderRename(state => state.clear);
  const requestedHeader = rows.some(
    row => row.id === requested && row.kind === 'header',
  );
  const stop = (): void => {
    setChosen(null);
    clearRequest();
  };
  const start = (id: string): void => {
    if (
      editable &&
      rows.some(row => row.id === id && (row.kind === 'header' || isNamed(row)))
    ) {
      setChosen(id);
    }
  };
  const afterMenu = useMenuHandoff<{id: string; serviceId: string | null}>(
    menuOpen,
    target => {
      if (target.serviceId === serviceId) start(target.id);
    },
  );
  return {
    renaming: chosen ?? (requestedHeader ? requested : null),
    /** Opens the name of row `id` for typing. */
    start,
    stop,
    afterMenu,
    /** How an item row's name field checks and saves, or none for a row without a name. */
    itemRename: (row: ServiceRow): RenameContract | undefined =>
      isNamed(row)
        ? {
            cancelBlank: true,
            maxLength: SERVICE_LIMITS.itemName,
            onCommit: name =>
              save(() => renameOrderItem(createServiceItemId(row.id), name)),
            onClose: stop,
          }
        : undefined,
  };
}
