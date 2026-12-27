import type {LlpApi} from '@contracts/ipc/api';
import {copyName} from '@core/common/copyName';
import {limitReason} from '@core/common/limitReason';
import type {Result} from '@core/common/result';
import {
  moveSelection,
  orderedSelection,
  moveSelectionByKey,
  type SelectionMove,
} from '@core/common/selectionOrder';
import {
  createServiceItemId,
  type ServiceItemId,
  type SongId,
  type ThemeId,
} from '@core/schema/common/ids';
import {
  SERVICE_LIMITS,
  isItemOfKind,
  type Service,
  type ServiceItem,
} from '@core/schema/services/service';
import {sectionInsertIndex, sectionBoundaryIndex} from '@core/services';
import {songItem, withTheme} from '@core/slides';
import {themeOf} from '@core/theme';
import {
  useThemes,
  slideMaking,
  songItemOptions,
} from '@renderer/platform/documents/themes';
import {
  editOpenService,
  insertionUndo,
  type EditOptions,
  type OpenServiceResult,
  type OrderChange,
} from './openService';
import {noticeTime} from '@renderer/ui/popups/notices';
import type {Report} from './serviceEdit';
import {selectAddedItem} from './selectAddedItem';
import {useShow} from '../show/showStore';

type Order = Service['order'];

/** What a refused add says when the 예배 순서 has reached its item limit. */
export const ORDER_FULL_REASON = limitReason(
  '예배 순서 항목',
  SERVICE_LIMITS.items,
);

function isHeader(item: ServiceItem): boolean {
  return item.kind === 'header';
}

function newItemId(): ServiceItemId {
  return createServiceItemId(crypto.randomUUID());
}

function refuse(
  reason: 'invalid' | 'not-found',
  message: string,
): Result<never, {readonly reason: typeof reason; readonly message: string}> {
  return {ok: false, error: {reason, message}};
}

function insertionIndex(order: Order, beforeId: ServiceItemId | null): number {
  return beforeId === null
    ? order.length
    : order.findIndex(item => item.id === beforeId);
}

function hasAll(order: Order, ids: readonly ServiceItemId[]): boolean {
  return ids.every(id => order.some(item => item.id === id));
}

/** Refuses a change that would pass the item limit. */
function within(change: OrderChange): OrderChange {
  return service => {
    const result = change(service);
    return result.ok &&
      result.value.length > service.order.length &&
      result.value.length > SERVICE_LIMITS.items
      ? {ok: false, error: {reason: 'full', message: ORDER_FULL_REASON}}
      : result;
  };
}

/** Changes the order and selects the item that was added to it. */
async function add(
  change: OrderChange,
  added: () => string | undefined,
  {
    focus = false,
    inserted,
  }: {readonly focus?: boolean; readonly inserted?: readonly string[]} = {},
): Promise<OpenServiceResult> {
  const {serviceId, openItemId} = useShow.getState();
  const result = await editOpenService(within(change), {selectInserted: true});
  const id = added();
  if (result.ok && result.value && serviceId !== null && id !== undefined) {
    selectAddedItem(serviceId, id, {cursor: openItemId, focus, inserted});
  }
  return result;
}

function edit(
  change: OrderChange,
  options?: EditOptions,
): Promise<OpenServiceResult> {
  return editOpenService(within(change), options);
}

/** Removes items from the open 예배 순서; refused when one is already gone. */
export function removeItems(
  itemIds: readonly ServiceItemId[],
  options?: EditOptions,
): Promise<OpenServiceResult> {
  return edit(({order}) => {
    if (!hasAll(order, itemIds)) {
      return refuse('not-found', 'An item no longer exists');
    }
    const ids = new Set(itemIds);
    return {ok: true, value: order.filter(item => !ids.has(item.id))};
  }, options);
}

/** Moves items in front of `beforeId`, or to the end when it is null. */
export function moveItems(
  itemIds: readonly ServiceItemId[],
  beforeId: ServiceItemId | null,
): Promise<OpenServiceResult> {
  return edit(
    ({order}) => {
      if (!hasAll(order, itemIds)) {
        return refuse('not-found', 'An item no longer exists');
      }
      const moving = orderedSelection(order, new Set(itemIds), isHeader);
      const ids = new Set(moving.map(row => row.id));
      if (beforeId !== null && ids.has(beforeId)) {
        return {ok: true, value: order};
      }
      const requested = insertionIndex(order, beforeId);
      if (requested < 0) return refuse('not-found', 'The drop target is gone');
      const index = moving.some(isHeader)
        ? sectionBoundaryIndex(order, requested, isHeader)
        : requested;
      return {ok: true, value: moveSelection(order, ids, index)};
    },
    {movedIds: itemIds},
  );
}

/** Moves selected item rows in one edit. */
export function moveItemsStep(
  itemIds: readonly ServiceItemId[],
  direction: SelectionMove,
  options?: EditOptions,
): Promise<OpenServiceResult> {
  return edit(
    service => {
      const selected = new Set(itemIds);
      if (
        itemIds.some(
          id => !service.order.some(item => item.id === id && !isHeader(item)),
        )
      ) {
        return refuse('not-found', 'An item no longer exists');
      }
      const order = moveSelectionByKey(service.order, selected, direction);
      return {ok: true, value: order};
    },
    {...options, movedIds: itemIds},
  );
}

/** Copies selected rows and complete sections once, in document order. */
export function duplicateItems(
  copyIds: ReadonlyMap<ServiceItemId, ServiceItemId>,
): Promise<OpenServiceResult> {
  return edit(
    ({order}) => {
      if (!hasAll(order, [...copyIds.keys()])) {
        return refuse('not-found', 'An item no longer exists');
      }
      const selected = orderedSelection(
        order,
        new Set(copyIds.keys()),
        isHeader,
      );
      const last = selected.at(-1);
      if (last === undefined) return {ok: true, value: order};
      const headers = order.flatMap(row => (isHeader(row) ? [row.name] : []));
      const copies = selected.map(row => {
        const id = copyIds.get(row.id) ?? newItemId();
        if (!isHeader(row)) return {...row, id};
        const name = copyName(row.name, headers);
        headers.push(name);
        return {...row, id, name};
      });
      return insertCopies(order, copies, last.id);
    },
    {selectInserted: true},
  );
}

/** Renames a header or an item; a blank name keeps the old one. */
export function renameItem(
  itemId: ServiceItemId,
  name: string,
): Promise<OpenServiceResult> {
  return edit(({order}) => {
    const item = order.find(row => row.id === itemId);
    if (item === undefined) {
      return refuse('not-found', 'The item no longer exists');
    }
    const next = name.trim();
    return {
      ok: true,
      value:
        next === '' || next === item.name
          ? order
          : order.map(row => (row.id === itemId ? {...item, name: next} : row)),
    };
  });
}

/** Inserts a new item before another, or at the end. */
export function insertItem(
  item: ServiceItem,
  beforeId: ServiceItemId | null,
  options:
    | boolean
    | {
        readonly focus: boolean;
        readonly announcement?:
          {readonly name: string; readonly report: Report} | undefined;
      } = false,
): Promise<OpenServiceResult> {
  const {focus, announcement} =
    typeof options === 'boolean'
      ? {focus: options, announcement: undefined}
      : options;
  return insertBefore([item], beforeId, focus).then(result => {
    if (result.ok && result.value && announcement) {
      const {name, report} = announcement;
      report({
        key: `order:add:${item.id}`,
        kind: 'info',
        icon: 'plus',
        title: `${name} 예배 순서에 추가함`,
        time: noticeTime(),
        actions: insertionUndo(item.id, report),
      });
    }
    return result;
  });
}

/** Inserts a selection at the indicated line in one edit. */
export function insertBefore(
  items: readonly ServiceItem[],
  beforeId: ServiceItemId | null,
  focus = false,
): Promise<OpenServiceResult> {
  return add(
    ({order}) => {
      const index = insertionIndex(order, beforeId);
      if (index < 0) return refuse('not-found', 'The drop target is gone');
      return {
        ok: true,
        value: [...order.slice(0, index), ...items, ...order.slice(index)],
      };
    },
    () => items.at(-1)?.id,
    {focus, inserted: items.map(item => item.id)},
  );
}

/** Inserts a library song, with slides of its own. */
export async function insertSong(
  api: Pick<LlpApi, 'songs'>,
  songId: SongId,
  {
    before,
    focus = false,
    announce,
  }: {
    readonly before: ServiceItemId | null;
    readonly focus?: boolean;
    readonly announce?: Report | undefined;
  },
): Promise<OpenServiceResult> {
  const song = await api.songs.get(songId);
  return song?.song.id === songId
    ? insertItem(
        songItem(song.song, slideMaking(), songItemOptions()),
        before,
        {
          focus,
          announcement: announce && {name: song.song.title, report: announce},
        },
      )
    : refuse('not-found', 'The song no longer exists');
}

/** A copied section starts at the next header boundary, even from an item. */
function insertCopies(
  order: Order,
  items: readonly ServiceItem[],
  afterId: ServiceItemId | null,
): ReturnType<OrderChange> {
  const selected =
    afterId === null
      ? order.length - 1
      : order.findIndex(item => item.id === afterId);
  if (afterId !== null && selected < 0) {
    return refuse('not-found', 'The paste target is gone');
  }
  const next =
    items[0]?.kind === 'header'
      ? order.findIndex((item, index) => index > selected && isHeader(item))
      : selected + 1;
  const index = next < 0 ? order.length : next;
  return {
    ok: true,
    value: [...order.slice(0, index), ...items, ...order.slice(index)],
  };
}

/** Inserts the whole copied selection in one step. */
export function insertItems(
  items: readonly ServiceItem[],
  afterId: ServiceItemId | null,
): Promise<OpenServiceResult> {
  return edit(({order}) => insertCopies(order, items, afterId), {
    selectInserted: true,
  });
}

/** Inserts an item at the end of the section that holds the selected row. */
export function insertItemInSection(
  item: ServiceItem,
  selectedId: string | null,
  {select = true}: {readonly select?: boolean} = {},
): Promise<OpenServiceResult> {
  const change: OrderChange = ({order}) => {
    const index = sectionInsertIndex(order, selectedId, isHeader);
    return {
      ok: true,
      value: [...order.slice(0, index), item, ...order.slice(index)],
    };
  };
  return select ? add(change, () => item.id) : edit(change);
}

/** Changes the selected visual media items together as one order edit. */
export function setMediaThemes(
  ids: readonly string[],
  theme: ThemeId,
): Promise<OpenServiceResult> {
  if (themeOf(useThemes.getState().themes, theme)?.purpose !== 'media') {
    return Promise.resolve(refuse('invalid', 'Not a media theme'));
  }
  return editOpenService(service => ({
    ok: true,
    value: service.order.map(item =>
      isItemOfKind(item, 'media') &&
      ids.includes(item.id) &&
      item.slides.length > 0
        ? {...item, slides: item.slides.map(slide => withTheme(slide, theme))}
        : item,
    ),
  }));
}
