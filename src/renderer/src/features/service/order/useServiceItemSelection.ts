import {useShow} from '@renderer/session/show/showStore';
import {openItem} from '@renderer/session/show/show';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {useHistoryFocus} from '@renderer/platform/undo/listHistory';
import {
  useLayoutEffect,
  type RefObject,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  undoTimeline,
  type UndoPlace,
} from '@renderer/platform/undo/undoTimeline';

import {recordSelection} from '@core/common/undoHistory';
import {watchOrderSelection} from '@renderer/session/service/orderHistorySelection';

interface Selection {
  readonly serviceId: string | null;
  readonly cursor: string | null;
  /** The open item when the rows were chosen, until it becomes `cursor`. */
  readonly from: string | null;
  /** The cursor reached `cursor` once, so `from` no longer counts. */
  readonly reached: boolean;
  readonly anchor: string | null;
  readonly ids: readonly string[];
}
interface Modifiers {
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
}
const SINGLE: Modifiers = {ctrlKey: false, shiftKey: false};

/** Keeps the open item as the cursor while selecting rows for item commands. */
export function useServiceItemSelection({
  serviceId,
  list,
  cursor,
  ids,
  onSelect,
}: {
  readonly serviceId: string | null;
  readonly cursor: string | null;
  readonly ids: readonly string[];
  readonly list?: RefObject<HTMLElement | null>;
  readonly onSelect: (id: string) => void;
}) {
  const [choice, setChoice] = useState<Selection | null>(null);
  const modifiers = useRef<Modifiers>(SINGLE);
  // NOTE(0913vision): Opening the chosen row takes a moment; until it is open
  // the rows stay chosen, so a key pressed meanwhile acts on them. The open
  // item changed by anything else starts the choice anew, also when it goes
  // back to the item open before: the blue row leaning back to LIVE once held
  // a row clicked to look ahead (church check, Nov 28).
  if (
    choice !== null &&
    !choice.reached &&
    choice.serviceId === serviceId &&
    choice.cursor === cursor
  ) {
    setChoice({...choice, reached: true});
  }
  const current =
    choice?.serviceId === serviceId &&
    (choice.cursor === cursor || (!choice.reached && choice.from === cursor))
      ? choice
      : null;
  const selected = new Set(
    (current?.ids ?? (cursor === null ? [] : [cursor])).filter(id =>
      ids.includes(id),
    ),
  );
  const active = current?.cursor ?? cursor;
  const remember = (values: readonly string[], next: string): void => {
    setChoice({
      serviceId,
      cursor: next,
      from: cursor,
      reached: false,
      anchor: values[0] ?? next,
      ids: values,
    });
  };
  useLayoutEffect(() =>
    watchOrderSelection(
      rows => {
        const node = list?.current;
        if (node == null || node.closest('[inert]')) return undefined;
        return recordSelection(rows, selected, active);
      },
      (values, next) => {
        const node = list?.current;
        if (node == null || node.closest('[inert], [hidden]')) return false;
        remember(values, next);
        return true;
      },
    ),
  );
  const setRestore = useHistoryFocus(list);
  const pending = useRef<{
    place: Extract<UndoPlace, {kind: 'service'}>;
    current: () => boolean;
  } | null>(null);
  const restoreRows = useEffectEvent(() => {
    const request = pending.current;
    if (request === null) return;
    if (!request.current()) {
      pending.current = null;
      return;
    }
    const {place} = request;
    const expected = place.orderIds;
    const {rows: shown, serviceId: active} = useShow.getState();
    if (active !== serviceId || list?.current?.closest('[inert]')) {
      pending.current = null;
      return;
    }
    if (
      expected !== undefined &&
      (shown.length !== expected.length ||
        shown.some((row, index) => row.id !== expected[index]))
    ) {
      return;
    }
    pending.current = null;
    const values = place.itemIds ?? [place.itemId];
    const focus = place.selection?.focus;
    const last =
      focus !== undefined && values.includes(focus) ? focus : values.at(-1);
    if (last !== undefined) {
      remember(values, last);
      if (
        place.selection !== undefined &&
        list?.current?.closest('[inert]') === null
      ) {
        openItem(last);
        setRestore(last);
      }
    }
  });
  // NOTE(0913vision): The order projection can arrive before or after the reply.
  useLayoutEffect(() => {
    const stop = undoTimeline.onPlace(place => {
      if (place.kind !== 'service' || place.slideId !== undefined) return;
      pending.current = {place, current: historyFocusRequest()};
      restoreRows();
    });
    const unsubscribe = useShow.subscribe((view, previous) => {
      if (view.rows !== previous.rows) restoreRows();
    });
    return () => {
      pending.current = null;
      stop();
      unsubscribe();
    };
  }, [serviceId]);
  const replace = (values: readonly string[], next: string): void => {
    pending.current = null;
    remember(values, next);
    onSelect(next);
  };
  const choose = (id: string, keys: Modifiers): void => {
    pending.current = null;
    const anchor = current?.anchor ?? cursor ?? id;
    const start = ids.indexOf(anchor);
    const end = ids.indexOf(id);
    if (keys.shiftKey && start >= 0 && end >= 0) {
      const range = ids.slice(Math.min(start, end), Math.max(start, end) + 1);
      setChoice({
        serviceId,
        cursor: id,
        from: cursor,
        reached: false,
        anchor,
        ids: keys.ctrlKey ? [...new Set([...selected, ...range])] : range,
      });
    } else if (keys.ctrlKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setChoice({
        serviceId,
        cursor: id,
        from: cursor,
        reached: false,
        anchor: id,
        ids: [...next],
      });
    } else {
      setChoice({
        serviceId,
        cursor: id,
        from: cursor,
        reached: false,
        anchor: id,
        ids: [id],
      });
    }
    onSelect(id);
  };
  return {
    selected,
    active,
    replace,
    select: (id: string): void => {
      const keys = modifiers.current;
      modifiers.current = SINGLE;
      choose(id, keys);
    },
    captureClick: (event: MouseEvent): void => {
      modifiers.current = {ctrlKey: event.ctrlKey, shiftKey: event.shiftKey};
    },
    captureKey: (event: KeyboardEvent): void => {
      modifiers.current = SINGLE;
      if (
        !event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        !(event.target instanceof HTMLElement) ||
        !event.target.matches('[role="option"]')
      ) {
        return;
      }
      const index = ids.indexOf(event.target.dataset['value'] ?? '');
      const next =
        event.key === 'ArrowDown'
          ? ids[Math.min(ids.length - 1, index + 1)]
          : event.key === 'ArrowUp'
            ? ids[Math.max(0, index - 1)]
            : event.key === 'Home'
              ? ids[0]
              : event.key === 'End'
                ? ids.at(-1)
                : undefined;
      if (next === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      choose(next, event);
      [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')]
        .find(row => row.dataset['value'] === next)
        ?.focus();
    },
  };
}
