import {orderFocusTarget} from '@renderer/ui/lists/orderEntry';
import {chooseInsertedRows} from './orderHistorySelection';
import {useShow} from '../show/showStore';

/** Reveals an inserted row after React has rendered the service projection. */
export function revealAddedItem(itemId: string, focus = false): void {
  requestAnimationFrame(() => {
    if (useShow.getState().openItemId !== itemId) return;
    // NOTE(0913vision): 진행 stays built, inert and hidden, while 준비 shows;
    // only the list on screen scrolls.
    const rows = document.querySelectorAll<HTMLElement>('[data-order-id]');
    const row = [...rows].find(
      row =>
        row.dataset['orderId'] === itemId &&
        row.closest('[inert], [hidden]') === null,
    );
    row?.scrollIntoView({block: 'nearest'});
    if (!focus || row?.contains(document.activeElement)) return;
    const target =
      [...(row?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].find(
        option => option.dataset['value'] === itemId,
      ) ??
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-service-order] [role="listbox"]',
        ),
      ].find(box => box.closest('[inert], [hidden]') === null);
    if (!target) return;
    // NOTE(0913vision): New options get their tab stop in a microtask.
    if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
    orderFocusTarget(target).focus({preventScroll: true});
  });
}

/** Selects a saved insertion when its projection arrives, unless the user moved on. */
export function selectAddedItem(
  serviceId: string,
  itemId: string,
  {
    cursor,
    focus = false,
    inserted,
  }: {
    readonly cursor: string | null;
    readonly focus?: boolean;
    readonly inserted?: readonly string[] | undefined;
  },
): void {
  let stop = (): void => undefined;
  const cancel = (): void => {
    clearTimeout(timeout);
    stop();
  };
  const check = (): void => {
    const view = useShow.getState();
    if (view.serviceId !== serviceId || view.openItemId !== cursor) {
      cancel();
      return;
    }
    if (!view.rows.some(row => row.id === itemId)) return;
    if (inserted?.some(id => !view.rows.some(row => row.id === id))) return;
    cancel();
    if (inserted && inserted.length > 1) chooseInsertedRows(inserted, itemId);
    useShow.setState({openItemId: itemId, selectedTile: 0});
    revealAddedItem(itemId, focus);
  };
  const timeout = setTimeout(() => stop(), 10000);
  stop = useShow.subscribe(check);
  check();
}
