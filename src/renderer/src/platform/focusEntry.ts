import {orderFocusTarget, selectedOrderRow} from '../ui/lists/orderEntry';

export const LIST_ENTRY =
  '[role="listbox"] [role="option"]:not([aria-disabled="true"])';

/** The chosen row, or the first row of a list with no selection. */
export function listEntry(root: HTMLElement): HTMLElement | null {
  return (
    selectedOrderRow(root) ??
    root.querySelector<HTMLElement>(`${LIST_ENTRY}[aria-selected="true"]`) ??
    root.querySelector<HTMLElement>(LIST_ENTRY)
  );
}

/** Keep the viewport still unless the row needs to be revealed. */
export function focusEntry(target: HTMLElement): boolean {
  const entry = orderFocusTarget(target);
  const field =
    entry instanceof HTMLInputElement || entry instanceof HTMLTextAreaElement
      ? entry
      : null;
  const start = field?.selectionStart;
  const end = field?.selectionEnd;
  const direction = field?.selectionDirection;
  entry.focus({preventScroll: true});
  if (document.activeElement !== entry) return false;
  if (field && start != null && end != null) {
    field.setSelectionRange(start, end, direction ?? 'none');
  }
  if (
    entry.matches('[role="option"]') &&
    typeof entry.scrollIntoView === 'function'
  ) {
    entry.scrollIntoView({block: 'nearest', inline: 'nearest'});
  }
  return true;
}
