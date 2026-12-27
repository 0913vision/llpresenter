import {
  historyFocusRequest,
  useHistoryInput,
} from '@renderer/platform/undo/historyFocus';
import {useRef, useState} from 'react';
import type {TreeRow} from './LibraryList';

interface Request {
  readonly current: () => boolean;
  readonly id: string;
  readonly removedAt?: number;
}

/** Keep the old position across the feed update, including virtualized rows. */
export function useLibraryFocus() {
  useHistoryInput();
  const rows = useRef<readonly TreeRow[]>([]);
  const [request, setRequest] = useState<Request>();
  const [actions] = useState(() => ({
    updateRows: (next: readonly TreeRow[]) => {
      rows.current = next;
    },
    choose: (id: string) => setRequest({id, current: historyFocusRequest()}),
    removal: (id: string) => {
      const removedAt = rows.current.findIndex(row => row.id === id);
      return () =>
        setRequest({
          id,
          current: historyFocusRequest(),
          removedAt: Math.max(0, removedAt),
        });
    },
  }));
  return {
    ...actions,
    request,
    clear: () => setRequest(undefined),
  };
}

export type LibraryFocus = ReturnType<typeof useLibraryFocus>;

export function focusTarget(rows: readonly TreeRow[], request: Request) {
  const index = rows.findIndex(row => row.id === request.id);
  if (request.removedAt === undefined) return index;
  if (index >= 0) return -1;
  return Math.min(request.removedAt, rows.length - 1);
}
