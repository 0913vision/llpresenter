/** Expands selected sections once and returns rows in document order. */
export function orderedSelection<T extends {readonly id: string}>(
  rows: readonly T[],
  ids: ReadonlySet<string>,
  section?: (row: T) => boolean,
): readonly T[] {
  let included = false;
  return rows.filter(row => {
    if (section?.(row)) included = ids.has(row.id);
    return included || ids.has(row.id);
  });
}

/** Moves a selection to a gap in the original order, preserving relative order. */
export function moveSelection<T extends {readonly id: string}>(
  rows: readonly T[],
  ids: ReadonlySet<string>,
  boundary: number,
): readonly T[] {
  const selected = rows.filter(row => ids.has(row.id));
  if (selected.length === 0 || boundary < 0 || boundary > rows.length) {
    return rows;
  }
  return [
    ...rows.slice(0, boundary).filter(row => !ids.has(row.id)),
    ...selected,
    ...rows.slice(boundary).filter(row => !ids.has(row.id)),
  ];
}

/** True when inserting a selection at this original gap leaves its order unchanged. */
export function isUnchangedSelectionMove(
  ids: readonly string[],
  selected: ReadonlySet<string>,
  boundary: number,
): boolean {
  if (boundary < 0 || boundary > ids.length || selected.size === 0) {
    return false;
  }
  const moving = ids.filter(id => selected.has(id));
  if (moving.length === 0) return false;
  const rest = ids.filter(id => !selected.has(id));
  const index = ids.slice(0, boundary).filter(id => !selected.has(id)).length;
  const result = [...rest.slice(0, index), ...moving, ...rest.slice(index)];
  return result.every((id, position) => id === ids[position]);
}

export type SelectionMove = 'up' | 'down' | 'first' | 'last';

/** Moves the chosen rows together at an end, or steps each run past one neighbor. */
export function moveSelectionByKey<T extends {readonly id: string}>(
  rows: readonly T[],
  ids: ReadonlySet<string>,
  direction: SelectionMove,
): readonly T[] {
  const result =
    direction === 'first' || direction === 'last'
      ? moveSelection(rows, ids, direction === 'first' ? 0 : rows.length)
      : stepSelection(rows, ids, direction);
  return result.every((row, index) => row === rows[index]) ? rows : result;
}

function stepSelection<T extends {readonly id: string}>(
  rows: readonly T[],
  ids: ReadonlySet<string>,
  direction: 'up' | 'down',
): readonly T[] {
  const result = [...rows];
  const step = direction === 'up' ? -1 : 1;
  for (
    let index = step < 0 ? 1 : rows.length - 2;
    index >= 0 && index < rows.length;
    index -= step
  ) {
    const row = result[index];
    const neighbor = result[index + step];
    if (
      row !== undefined &&
      neighbor !== undefined &&
      ids.has(row.id) &&
      !ids.has(neighbor.id)
    ) {
      result[index] = neighbor;
      result[index + step] = row;
    }
  }
  return result;
}
