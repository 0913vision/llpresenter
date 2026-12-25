import {recordSelection, type ListSelection} from '@core/common/undoHistory';
import {useShow} from '../show/showStore';

type Rows = ReadonlyArray<{readonly id: string}>;
type Reader = (rows: Rows) => ListSelection | undefined;
const readers = new Set<Reader>();

/** Only the visible order list supplies a choice when both workspaces are mounted. */
export function watchOrderSelection(read: Reader): () => void {
  readers.add(read);
  return () => {
    readers.delete(read);
  };
}

export function orderSelection(rows: Rows): ListSelection {
  for (const read of readers) {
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
