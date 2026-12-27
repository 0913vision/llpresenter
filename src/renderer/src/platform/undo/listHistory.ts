import {historyFocusRequest, useHistoryInput} from './historyFocus';
import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {
  recordSelection,
  restoreSelection,
  type ListSelection,
} from '@core/common/undoHistory';
import type {UndoOwner} from './undoTimeline';

type Rows = ReadonlyArray<{readonly id: string}>;
interface List {
  readonly read: () => ListSelection;
  readonly restore: (selection: ListSelection) => boolean;
}
const lists = new WeakMap<UndoOwner, Set<List>>();

export function captureRows(owner: UndoOwner): ListSelection | undefined {
  for (const list of lists.get(owner) ?? []) {
    const selection = list.read();
    if (selection.ids.length > 0) return selection;
  }
  return undefined;
}

export function revealRows(
  owner: UndoOwner,
  selection: ListSelection | undefined,
): boolean {
  if (selection === undefined) return false;
  for (const list of lists.get(owner) ?? []) {
    if (list.restore(selection)) return true;
  }
  return false;
}

/** A mounted list supplies its current choice and handles its own virtual window. */
export function useHistoryRows(
  owner: UndoOwner | null,
  {
    rows,
    selected,
    select,
    root,
    chosen,
    restoreFocus,
  }: {
    readonly rows: Rows;
    readonly selected: string | null | undefined;
    readonly select?: (id: string, ids: readonly string[]) => void;
    readonly root?: RefObject<HTMLElement | null> | undefined;
    /** A list that can request a row before the restored document arrives. */
    readonly restoreFocus?: (id: string) => void;
    readonly chosen?: ReadonlySet<string> | undefined;
  },
): void {
  const focusRow = useHistoryFocus(root);
  useLayoutEffect(() => {
    if (owner === null) return;
    const registered = lists.get(owner) ?? new Set<List>();
    lists.set(owner, registered);
    const list: List = {
      read: () => {
        const held = document.activeElement?.closest<HTMLElement>(
          '[data-reflow-id], [role="option"]',
        );
        const focus = root?.current?.contains(held ?? null)
          ? (held?.dataset['reflowId'] ?? held?.dataset['value'])
          : selected;
        const id = selected ?? focus;
        return recordSelection(
          rows,
          chosen ?? new Set(id == null ? [] : [id]),
          focus,
        );
      },
      restore: recorded => {
        if (root?.current?.closest('[inert]')) return false;
        if (restoreFocus && recorded.focus !== undefined) {
          restoreFocus(recorded.focus);
          return true;
        }
        const selection = restoreSelection(rows, recorded);
        if (selection?.focus === undefined) {
          return false;
        }
        select?.(selection.focus, selection.ids);
        focusRow(selection.focus);
        return true;
      },
    };
    registered.add(list);
    return () => {
      registered.delete(list);
    };
  });
}

export function useHistoryFocus(
  root?: RefObject<HTMLElement | null>,
): (id: string) => void {
  useHistoryInput();
  const pending = useRef<{id: string; current: () => boolean} | undefined>(
    undefined,
  );
  const [, setRequest] = useState(0);
  useLayoutEffect(() => {
    const request = pending.current;
    if (request === undefined) return;
    if (!request.current()) {
      pending.current = undefined;
      return;
    }
    if (root?.current?.closest('[inert]')) {
      return;
    }
    const row = [
      ...(root?.current?.querySelectorAll<HTMLElement>(
        '[data-reflow-id], [role="option"]',
      ) ?? []),
    ].find(
      node =>
        (node.dataset['reflowId'] ?? node.dataset['value']) === request.id,
    );
    if (row === undefined) return;
    const target = orderFocusTarget(row);
    (target.matches('[role="option"]')
      ? target
      : (target.querySelector<HTMLElement>('button, input, [tabindex]') ??
        target)
    ).focus({preventScroll: true});
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({block: 'nearest'});
    }
    pending.current = undefined;
  });
  return id => {
    if (root === undefined) return;
    pending.current = {id, current: historyFocusRequest()};
    setRequest(value => value + 1);
  };
}
