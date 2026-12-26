export const ORDER_LIST = '[role="listbox"][aria-label="예배 순서"]';

/** The active selection wins even while the list is updating its tab stops. */
export function selectedOrderRow(list: HTMLElement): HTMLElement | null {
  if (!list.matches(ORDER_LIST)) return null;
  const selected = [
    ...list.querySelectorAll<HTMLElement>(
      '[role="option"][aria-selected="true"]:not([aria-disabled="true"])',
    ),
  ];
  const cursor = list.closest<HTMLElement>('[data-service-order]')?.dataset[
    'orderCursor'
  ];
  return (
    selected.find(
      row => cursor !== undefined && row.dataset['value'] === cursor,
    ) ??
    selected.find(row => row.tabIndex === 0) ??
    selected[0] ??
    null
  );
}

/** Resolve a remembered order option at the time focus returns. */
export function orderFocusTarget(entry: HTMLElement): HTMLElement {
  if (!entry.matches('[role="option"]')) return entry;
  const list = entry.closest<HTMLElement>('[role="listbox"]');
  return (list && selectedOrderRow(list)) ?? entry;
}
