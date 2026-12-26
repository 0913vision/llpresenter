import type {ServiceRow} from '@core/presentation';
import {rowsToCopy} from '../orderRows';
import {useLayoutEffect, useRef, useSyncExternalStore} from 'react';
import {createServiceId, createServiceItemId} from '@core/schema/common/ids';
import {SERVICE_LIMITS} from '@core/schema/services/service';
import {
  NO_SERVICE_REASON,
  orderEditReason,
} from '@renderer/session/service/orderReasons';
import {revealAddedItem} from '@renderer/session/service/selectAddedItem';
import {serviceItemClipboardFor} from '@renderer/session/service/serviceItemClipboard';
import {
  insertItems,
  ORDER_FULL_REASON,
} from '@renderer/session/service/serviceOrderEdits';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import type {useServiceOrderEditing} from '@renderer/session/service/useServiceOrderEditing';
import {liveItemReason} from '@renderer/session/service/liveGuard';
import {useShow} from '@renderer/session/show/showStore';

/** Why 붙여넣기 has nothing to put in the 예배 순서. */
export const EMPTY_CLIPBOARD =
  '붙여넣을 예배 순서 항목이 없습니다. 항목을 복사한 뒤 다시 붙여넣으십시오.';
const NO_ITEMS = '복사할 항목을 선택하십시오.';
function noop(): void {
  return undefined;
}
function emptyCount(): number {
  return 0;
}

/** Connects the item clipboard to the same save/history path as other row edits. */
export function useServiceItemClipboard({
  rows,
  serviceId,
  selected,
  editable,
  itemCount,
  remove,
  editing,
  onProblem,
  onPasted,
}: {
  readonly rows: readonly ServiceRow[];
  readonly serviceId: string | null;
  readonly selected: ReadonlySet<string>;
  readonly editable: boolean;
  readonly itemCount: number;
  readonly remove: (ids: readonly string[]) => void;
  readonly editing: ReturnType<typeof useServiceOrderEditing>;
  readonly onProblem: (notice: Notice) => void;
  readonly onPasted: (ids: readonly string[]) => void;
}) {
  const api = window.llp;
  const clipboard =
    api === undefined ? undefined : serviceItemClipboardFor(api);
  const count = useSyncExternalStore(
    clipboard?.subscribe ?? (() => noop),
    clipboard?.getCount ?? emptyCount,
  );
  const copyReason =
    api === undefined || serviceId === null || selected.size === 0
      ? NO_ITEMS
      : undefined;
  const pasteProblem =
    count === 0
      ? EMPTY_CLIPBOARD
      : itemCount + count > SERVICE_LIMITS.items
        ? ORDER_FULL_REASON
        : undefined;
  const pasteReason =
    serviceId === null
      ? NO_SERVICE_REASON
      : orderEditReason(editable, pasteProblem);
  const pending = useRef<{
    serviceId: string;
    cursor: string | null;
    ids: readonly string[];
  } | null>(null);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current = null;
    };
  }, []);
  const selectPasted = (): void => {
    const paste = pending.current;
    if (paste === null) return;
    const now = useShow.getState();
    if (
      !mounted.current ||
      now.serviceId !== paste.serviceId ||
      now.openItemId !== paste.cursor
    ) {
      pending.current = null;
      return;
    }
    if (paste.ids.every(id => now.rows.some(row => row.id === id))) {
      pending.current = null;
      onPasted(paste.ids);
      const last = paste.ids.at(-1);
      if (last !== undefined) revealAddedItem(last);
    }
  };
  useLayoutEffect(selectPasted);
  const copyRows = async (
    ids: ReadonlySet<string>,
    expectedRevision?: number,
  ): Promise<boolean> => {
    if (clipboard === undefined || serviceId === null || ids.size === 0) {
      return false;
    }
    const result = await clipboard.copy(
      createServiceId(serviceId),
      ids,
      expectedRevision,
    );
    if (result.ok) return result.value;
    onProblem(
      warningNotice(
        'service-order:copy',
        result.error === 'full'
          ? '항목을 복사하지 못했습니다. 복사할 데이터가 너무 큽니다.'
          : '항목을 복사하지 못했습니다.',
      ),
    );
    return false;
  };
  const copy = (ids: ReadonlySet<string> = selected): Promise<boolean> => {
    const expanded = new Set(rowsToCopy(rows, ids));
    if ([...ids].some(id => !expanded.has(id))) return Promise.resolve(false);
    return copyRows(expanded);
  };
  const cut = async (chosen: readonly string[]): Promise<void> => {
    const ids = rowsToCopy(rows, new Set(chosen));
    const snapshot = useShow.getState();
    if (
      !editable ||
      snapshot.serviceId !== serviceId ||
      snapshot.rows !== rows ||
      chosen.some(id => !ids.includes(id)) ||
      snapshot.readOnly ||
      snapshot.revision === null ||
      liveItemReason(ids) !== undefined
    ) {
      return;
    }
    if (!(await copyRows(new Set(ids), snapshot.revision))) return;
    const current = useShow.getState();
    if (
      mounted.current &&
      current.serviceEpoch === snapshot.serviceEpoch &&
      current.rows === snapshot.rows &&
      current.revision === snapshot.revision &&
      !current.readOnly &&
      liveItemReason(ids) === undefined
    ) {
      remove(ids);
    }
  };
  const paste = async (afterId: string | null): Promise<void> => {
    if (clipboard === undefined || serviceId === null || !editable) {
      return;
    }
    const cursor = useShow.getState().openItemId;
    await clipboard.ready();
    const current = useShow.getState();
    if (current.serviceId !== serviceId || current.readOnly) return;
    const items = clipboard.createItems();
    if (items.length === 0) return;
    const saved = await editing.save(() =>
      insertItems(
        items,
        afterId === null ? null : createServiceItemId(afterId),
      ),
    );
    if (saved) {
      pending.current = {serviceId, cursor, ids: items.map(item => item.id)};
      selectPasted();
    }
  };
  return {count, cut, copy, paste, copyReason, pasteReason};
}
