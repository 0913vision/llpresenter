import type {LabelColumns} from '@core/schema/services/labels';

/** The number of columns to draw for the current filtered list. */
export function labelColumnCount(setting: LabelColumns, count: number): number {
  if (setting !== 'auto') return Number(setting);
  if (count <= 10) return 1;
  if (count <= 24) return 2;
  return 3;
}

/** The target in a column-filled list, or undefined for another key. */
export function labelGridTarget({
  index,
  count,
  columns,
  key,
}: {
  readonly index: number;
  readonly count: number;
  readonly columns: number;
  readonly key: string;
}): number | undefined {
  if (index < 0 || index >= count || columns < 1) return undefined;
  const height = Math.ceil(count / columns);
  const column = Math.floor(index / height);
  const start = column * height;
  const end = Math.min(start + height, count) - 1;
  switch (key) {
    case 'ArrowLeft':
      return column > 0 ? index - height : index;
    case 'ArrowRight':
      return index + height < count ? index + height : index;
    case 'ArrowUp':
      return index > start ? index - 1 : index;
    case 'ArrowDown':
      return index < end ? index + 1 : index;
    default:
      return undefined;
  }
}
