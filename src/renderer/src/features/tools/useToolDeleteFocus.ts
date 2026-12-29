import type {RefObject} from 'react';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {useHistoryFocus} from '@renderer/platform/undo/listHistory';
import {rowAfterDeletion} from '@renderer/ui/lists/selection/rowAfterDeletion';

/** Capture the visible order before a delete and focus its neighbor on success. */
export function useToolDeleteFocus<T extends {id: string}>(
  root: RefObject<HTMLElement | null> | undefined,
  rows: readonly T[],
  select: (id: T['id']) => void,
) {
  const focus = useHistoryFocus(root);
  return (item: T): (() => void) => {
    const current = historyFocusRequest();
    const remaining = rows.filter(row => row.id !== item.id);
    const id = rowAfterDeletion(rows, [item.id], remaining);
    const neighbor = remaining.find(row => row.id === id);
    return () => {
      if (!current() || !neighbor) return;
      select(neighbor.id);
      focus(neighbor.id);
    };
  };
}
