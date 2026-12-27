import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {useLayoutEffect, useRef, type RefObject} from 'react';
import {
  undoTimeline,
  useUndoTimeline,
} from '@renderer/platform/undo/undoTimeline';
import type {ServiceRow} from '@core/presentation';
import {rowAfterDeletion} from '@renderer/ui/lists/selection/rowAfterDeletion';

/** What an edit of the list remembers until the list shows its result. */
interface PendingFocus {
  readonly current: () => boolean;
  /** What had the focus when the edit was sent. */
  readonly held: Element | null;
  readonly rows: readonly ServiceRow[];
  readonly serviceId: string | null;
  readonly deleted: readonly string[] | undefined;
}

/**
 * Whether the operator put the focus somewhere else while the edit was on its
 * way, so the list must not take it back. What held it still holds it, or
 * still exists, or the focus is in another place than the list's deleted rows.
 */
function focusMovedOn(
  token: PendingFocus,
  active: Element | null,
  list: HTMLElement | null,
): boolean {
  if (active === token.held) {
    return (
      active !== document.body && active !== null && !list?.contains(active)
    );
  }
  // NOTE(0913vision): Moving a mounted row can blur it without disconnecting it.
  if (active === document.body && list?.contains(token.held)) return false;
  if (token.held?.isConnected === true) return true;
  return (
    active !== document.body &&
    active !== null &&
    !(list?.contains(active) === true && active.matches('[role="option"]'))
  );
}

/** Keeps a history/delete command in the list without stealing later focus. */
export function useOrderEditFocus({
  list,
  rows,
  serviceId,
  cursor,
}: {
  readonly list: RefObject<HTMLElement | null>;
  readonly rows: readonly ServiceRow[];
  readonly serviceId: string | null;
  readonly cursor: string | null;
}) {
  const pending = useRef<PendingFocus | null>(null);
  const {busy} = useUndoTimeline();
  // NOTE(0913vision): The replay's recorded choice owns focus once its rows are on screen.
  // Keep the neighbour fallback only for edits with no recorded choice.
  useLayoutEffect(
    () =>
      undoTimeline.onPlace(place => {
        if (
          place.kind === 'service' &&
          place.orderIds !== undefined &&
          pending.current?.deleted === undefined
        ) {
          pending.current = null;
        }
      }),
    [],
  );
  useLayoutEffect(() => {
    const token = pending.current;
    if (token === null) return;
    if (!token.current() || token.serviceId !== serviceId) {
      pending.current = null;
      return;
    }
    if (token.rows === rows || (token.deleted === undefined && busy)) return;
    pending.current = null;
    if (focusMovedOn(token, document.activeElement, list.current)) return;
    const remaining = new Set(rows.map(row => row.id));
    const deleted =
      token.deleted ??
      token.rows.filter(row => !remaining.has(row.id)).map(row => row.id);
    // NOTE(0913vision): Replay can remove a different row than the one
    // holding focus. Only a surviving cell with no removals keeps the key.
    if (
      deleted.length === 0 &&
      token.held === document.activeElement &&
      token.held?.isConnected &&
      token.held.closest('[role="option"]')
    ) {
      return;
    }
    const box = list.current?.querySelector<HTMLElement>('[role="listbox"]');
    const options = [
      ...(box?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
    ];
    const heldId =
      token.held?.closest<HTMLElement>('[role="option"]')?.dataset['value'];
    const nextId =
      deleted.length === 0
        ? undefined
        : rowAfterDeletion(
            token.rows,
            deleted,
            token.deleted === undefined
              ? rows
              : rows.filter(row => !deleted.includes(row.id)),
          );
    const target =
      options.find(
        option => option.dataset['value'] === (nextId ?? cursor ?? heldId),
      ) ??
      options[0] ??
      box;
    if (target === undefined || target === null) return;
    // NOTE(0913vision): New options get their tab stop in a later microtask.
    // An empty list needs a named focus target that can still receive Undo.
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    orderFocusTarget(target).focus({preventScroll: true});
  }, [list, rows, serviceId, cursor, busy]);
  return {
    arm: (deleted?: readonly string[]): (() => void) => {
      const token = {
        current: historyFocusRequest(),
        held: document.activeElement,
        rows,
        serviceId,
        deleted,
      };
      pending.current = token;
      return () => {
        if (pending.current === token) pending.current = null;
      };
    },
  };
}
