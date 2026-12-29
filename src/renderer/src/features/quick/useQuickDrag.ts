import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import {beforeRowMidpoint} from '@renderer/ui/lists/drag/rowDrag';
import {REORDER_THRESHOLD_PX} from '@renderer/ui/lists/drag/reorder';
import {useDragClickGuard} from '@renderer/ui/lists/drag/useDragClickGuard';

const ROW = '[data-quick-id]';

interface Drag {
  readonly id: string;
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly started: boolean;
  readonly before: string | null | undefined;
}

function beforeAt(
  list: HTMLElement,
  {x, y}: {readonly x: number; readonly y: number},
  ids?: readonly string[],
): string | null | undefined {
  const bounds = list.getBoundingClientRect();
  if (
    x < bounds.left ||
    x >= bounds.right ||
    y < bounds.top ||
    y >= bounds.bottom ||
    !list.contains(list.ownerDocument.elementFromPoint(x, y))
  ) {
    return undefined;
  }
  const viewport =
    ids === undefined ? null : list.parentElement?.getBoundingClientRect();
  let last: string | undefined;
  for (const row of list.querySelectorAll<HTMLElement>(ROW)) {
    const box = row.getBoundingClientRect();
    if (
      viewport &&
      viewport.height > 0 &&
      (box.bottom <= viewport.top || box.top >= viewport.bottom)
    ) {
      continue;
    }
    last = row.dataset['quickId'];
    if (beforeRowMidpoint(y, box)) return row.dataset['quickId'] ?? null;
  }
  const index = last === undefined ? -1 : (ids?.indexOf(last) ?? -1);
  return index >= 0 ? (ids?.[index + 1] ?? null) : null;
}

/**
 * Reorders the quick rows by dragging; does nothing unless `enabled`, and
 * reports a move with `onMove` as the id and the id it goes before, or null for
 * the end.
 */
export function useQuickDrag({
  enabled,
  revision,
  onMove,
  ids,
  listRef,
}: {
  readonly enabled: boolean;
  readonly revision: number | null;
  readonly onMove: (id: string, before: string | null) => void;
  readonly ids?: readonly string[] | undefined;
  readonly listRef?: RefObject<HTMLDivElement | null> | undefined;
}) {
  const internalList = useRef<HTMLDivElement>(null);
  const list = listRef ?? internalList;
  const click = useDragClickGuard();
  const aborted = useRef(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [seen, setSeen] = useState({enabled, revision});
  if (seen.enabled !== enabled || seen.revision !== revision) {
    setSeen({enabled, revision});
    if (drag !== null) {
      setDrag(null);
      setCancelled(true);
    }
  }
  const tracking = drag !== null;
  const move = useEffectEvent((event: globalThis.PointerEvent) => {
    if (
      aborted.current ||
      drag?.pointerId !== event.pointerId ||
      list.current === null
    ) {
      return;
    }
    if (
      !drag.started &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <=
        REORDER_THRESHOLD_PX
    ) {
      return;
    }
    click.markDragged();
    setDrag({
      ...drag,
      started: true,
      before: beforeAt(list.current, {x: event.clientX, y: event.clientY}, ids),
    });
  });
  const finish = useEffectEvent((event: globalThis.PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    setDrag(null);
    if (aborted.current) return;
    if (
      !drag.started &&
      !click.wasDragged() &&
      Math.hypot(event.clientX - drag.x, event.clientY - drag.y) <=
        REORDER_THRESHOLD_PX
    ) {
      return;
    }
    click.markDragged();
    if (list.current === null) return;
    const before = beforeAt(
      list.current,
      {x: event.clientX, y: event.clientY},
      ids,
    );
    if (before === undefined) return;
    const rows = [...list.current.querySelectorAll<HTMLElement>(ROW)];
    const index = ids
      ? ids.indexOf(drag.id)
      : rows.findIndex(row => row.dataset['quickId'] === drag.id);
    const next = ids
      ? (ids[index + 1] ?? null)
      : (rows[index + 1]?.dataset['quickId'] ?? null);
    if (index >= 0 && before !== drag.id && before !== next) {
      onMove(drag.id, before);
    }
  });
  const cancel = useEffectEvent(() => {
    aborted.current = true;
    if (drag !== null) click.markDragged();
    setDrag(null);
  });
  const escape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (
      event.key !== 'Escape' ||
      drag === null ||
      (!drag.started && !click.wasDragged())
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });
  useEffect(() => {
    if (!tracking) return undefined;
    const moving = (event: globalThis.PointerEvent): void => move(event);
    const up = (event: globalThis.PointerEvent): void => finish(event);
    const lost = (): void => cancel();
    const key = (event: globalThis.KeyboardEvent): void => escape(event);
    window.addEventListener('pointermove', moving);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('blur', lost);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointermove', moving);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('blur', lost);
      window.removeEventListener('keydown', key, true);
    };
  }, [tracking]);
  return {
    before: drag?.started ? drag.before : undefined,
    listProps: {
      ref: list,
      onPointerDownCapture: click.props.onPointerDownCapture,
      onDoubleClickCapture: click.props.onDoubleClickCapture,
      onPointerDown: (event: PointerEvent<HTMLDivElement>): void => {
        aborted.current = false;
        setCancelled(false);
        const row =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(ROW)
            : null;
        const id = row?.dataset['quickId'];
        if (
          !enabled ||
          event.target instanceof HTMLInputElement ||
          event.button !== 0 ||
          id === undefined ||
          !list.current?.contains(row)
        ) {
          return;
        }
        setDrag({
          id,
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          started: false,
          before: id,
        });
      },
      onClickCapture: (event: MouseEvent<HTMLDivElement>): void => {
        if (cancelled) click.markDragged();
        click.props.onClickCapture(event);
        if (event.defaultPrevented) setCancelled(false);
      },
    },
  };
}
