import {randomUUID} from 'node:crypto';
import {createServiceItemId, type ServiceItemId} from '@core/schema/common/ids';
import {type ServiceItem} from '@core/schema/services/service';

/** A fresh version 4 id, checked against the schema of its kind. */
export function newItemId(): ServiceItemId {
  return createServiceItemId(randomUUID());
}

/** Copies items with new ids, so a copy never shares an id with its source. */
export function copiedItems(
  items: readonly ServiceItem[],
): readonly ServiceItem[] {
  return items.map(item => ({...item, id: newItemId()}));
}
