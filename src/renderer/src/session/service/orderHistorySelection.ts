import {recordSelection, type ListSelection} from '@core/common/undoHistory';
import {useShow} from '../show/showStore';

type Rows = ReadonlyArray<{readonly id: string}>;
type Reader = (rows: Rows) => ListSelection | undefined;
type SelectionListener = (ids: readonly string[], focus: string) => boolean;
const readers = new Map<Reader, SelectionListener | undefined>();

export function chooseInsertedRows(
  ids: readonly string[],
  focus: string,
): void {
  for (const choose of readers.values()) {
    if (choose?.(ids, focus)) return;
  }
}

/** Only the visible order list supplies a choice when both workspaces are mounted. */
export function watchOrderSelection(
  read: Reader,
  choose?: SelectionListener,
): () => void {
  readers.set(read, choose);
  return () => {
    readers.delete(read);
  };
}

export function orderSelection(rows: Rows): ListSelection {
  for (const read of readers.keys()) {
    const selection = read(rows);
    if (selection !== undefined) return selection;
  }
  const {openItemId} = useShow.getState();
  return recordSelection(
    rows,
    new Set(openItemId === null ? [] : [openItemId]),
    openItemId,
  );
}
