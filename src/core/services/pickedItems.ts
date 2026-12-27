import {isItemOfKind, type ServiceItem} from '@core/schema/services/service';

/** Includes each selected child's header and keeps the source order (05). */
export function pickedItems(
  items: readonly ServiceItem[],
  wanted: ReadonlySet<string>,
): readonly ServiceItem[] {
  const selected = new Set(wanted);
  let header: ServiceItem | undefined;
  for (const item of items) {
    if (isItemOfKind(item, 'header')) {
      header = item;
    } else if (wanted.has(item.id) && header !== undefined) {
      selected.add(header.id);
    }
  }
  return items.filter(({id}) => selected.has(id));
}
