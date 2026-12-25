import {recordSelection, type ListSelection} from '@core/common/undoHistory';
import {useEffect, useMemo, useState} from 'react';
import {
  moveSelectionByKey,
  type SelectionMove,
} from '@core/common/selectionOrder';
import type {SongId} from '@core/schema/common/ids';
import {
  undoTimeline,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';
import type {TreeRow} from './LibraryList';

type SongRow = Extract<TreeRow, {kind: 'song'}>;
type Order = ReadonlyMap<SongId, number>;
const HISTORY_LIMIT = 200;

interface Step {
  readonly before: Order;
  readonly after: Order;
  readonly id: SongId;
}

function ordered(rows: readonly TreeRow[], order: Order): readonly TreeRow[] {
  if (order.size === 0) return rows;
  const groups = new Map<string | undefined, SongRow[]>();
  for (const row of rows) {
    if (row.kind !== 'song' || !order.has(row.id)) continue;
    const folder = row.row.song.folder;
    const group = groups.get(folder) ?? [];
    group.push(row);
    groups.set(folder, group);
  }
  for (const group of groups.values()) {
    group.sort((a, b) => (order.get(b.id) ?? 0) - (order.get(a.id) ?? 0));
  }
  return rows.map(row =>
    row.kind === 'song' && order.has(row.id)
      ? (groups.get(row.row.song.folder)?.pop() ?? row)
      : row,
  );
}

/** Keeps the manual order in the open list, within each folder's song slots. */
export function useLibraryOrder(sorted: readonly TreeRow[]) {
  const [order, setOrder] = useState<Order>(new Map());
  const [history] = useState(() => {
    const undo: Step[] = [];
    const redo: Step[] = [];
    let last: SongId | undefined;
    const owner: UndoOwner = {
      replay: kind => {
        const step = (kind === 'undo' ? undo : redo).pop();
        if (step === undefined) return Promise.resolve(false);
        if (kind === 'undo') {
          redo.push(step);
          setOrder(step.before);
        } else {
          undo.push(step);
          setOrder(step.after);
        }
        last = step.id;
        return Promise.resolve(true);
      },
      place: () =>
        last === undefined ? undefined : {kind: 'song', songId: last},
    };
    return {
      owner,
      record: (step: Step, after: ListSelection) => {
        undo.push(step);
        if (undo.length > HISTORY_LIMIT) undo.shift();
        redo.length = 0;
        undoTimeline.record(owner, undefined, {after});
      },
    };
  });
  useEffect(() => () => undoTimeline.forget(history.owner), [history]);
  const tree = useMemo(() => ordered(sorted, order), [sorted, order]);
  const reorder = (
    row: SongRow,
    chosen: ReadonlySet<SongId>,
    direction: SelectionMove,
  ): number | undefined => {
    const group = tree.filter(
      (item): item is SongRow =>
        item.kind === 'song' && item.row.song.folder === row.row.song.folder,
    );
    const moved = moveSelectionByKey(group, chosen, direction);
    if (moved === group) return undefined;
    const next = new Map<SongId, number>();
    for (const item of sorted) {
      if (item.kind !== 'song') continue;
      const rank = order.get(item.id);
      if (rank !== undefined) next.set(item.id, rank);
    }
    moved.forEach((item, index) => next.set(item.id, index));
    setOrder(next);
    const result = ordered(sorted, next);
    history.record(
      {before: order, after: next, id: row.id},
      recordSelection(result, chosen, row.id),
    );
    return result.findIndex(item => item.id === row.id);
  };
  return {tree, reorder, owner: history.owner};
}
