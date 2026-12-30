import {useLayoutEffect, useRef, useState} from 'react';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {rowAfterDeletion} from '@renderer/ui/lists/selection/rowAfterDeletion';

type Rows = ReadonlyArray<{readonly id: string}>;

interface Request {
  readonly before: Rows;
  readonly deleted: readonly string[];
  readonly current: () => boolean;
}

/** The edit reply and the published rows can arrive in either order. */
export function useMediaDeleteFocus(
  rows: Rows,
  reveal: (id: string | null) => void,
) {
  const viewport = useRef<HTMLDivElement>(null);
  const latestRows = useRef(rows);
  const [request, setRequest] = useState<Request | null>(null);
  const handled = useRef<Request | null>(null);
  // NOTE(0913vision): The provider owns selection. Publish it together with the grid's reveal
  // request after the new rows commit, so the grid sees the selected option.
  useLayoutEffect(() => {
    latestRows.current = rows;
    if (!request || request === handled.current || !request.current()) return;
    const left = new Set(rows.map(row => row.id));
    if (request.deleted.some(id => left.has(id))) return;
    handled.current = request;
    reveal(
      rowAfterDeletion(request.before, request.deleted, rows) ??
        rows[0]?.id ??
        null,
    );
  }, [request, rows, reveal]);

  const removeFromView = async (
    ids: readonly string[],
    remove: () => Promise<readonly string[]>,
  ) => {
    viewport.current?.focus({preventScroll: true});
    // NOTE(0913vision): Main publishes the list before it finishes moving the
    // file. A second Delete must work as soon as the first tile disappears.
    const pending = {
      before: latestRows.current,
      deleted: ids,
      current: historyFocusRequest(),
    };
    setRequest(pending);
    const deleted = await remove();
    if (deleted.length === ids.length) return;
    // NOTE(0913vision): Only a partial or failed batch needs a reply. A late
    // answer must never replace a newer request.
    setRequest(active => {
      if (active !== pending) return active;
      return deleted.length ? {...pending, deleted} : null;
    });
  };
  return {viewport, removeFromView};
}
