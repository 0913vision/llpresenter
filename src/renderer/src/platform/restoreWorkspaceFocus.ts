import {focusEntry, listEntry} from './focusEntry';
import {ORDER_LIST} from '../ui/lists/orderEntry';
import type {Workspace} from './WorkspaceNavigation';

const WORKSPACE_LIST: Record<Workspace, string> = {
  show: ORDER_LIST,
  prep: ORDER_LIST,
  library: '[aria-label="라이브러리 곡"], [aria-label="라이브러리 악보"]',
  screens: '[role="listbox"][aria-label="화면"]',
};

export function restoreShowFocus(previousFocus: HTMLElement | null): void {
  restoreWorkspaceFocus({tab: 'show', previousFocus});
}

/** Returns to the shortcut opener or the active workspace's chosen row. */
export function restoreWorkspaceFocus({
  tab,
  previousFocus,
}: {
  readonly tab: Workspace;
  readonly previousFocus?: HTMLElement | null;
}): void {
  if (
    previousFocus?.isConnected &&
    previousFocus !== document.body &&
    !previousFocus.closest('[hidden], [inert]') &&
    focusEntry(previousFocus)
  ) {
    return;
  }
  const list = [
    ...document.querySelectorAll<HTMLElement>(WORKSPACE_LIST[tab]),
  ].find(
    element =>
      element.matches('[role="listbox"]') &&
      !element.closest('[hidden], [inert]'),
  );
  const row = list && listEntry(list);
  if (row && focusEntry(row)) return;
  if (tab === 'show') {
    const grid = document.querySelector<HTMLElement>(
      '[data-show-slide-grid] [role="listbox"]',
    );
    if (grid && !grid.closest('[hidden], [inert]') && focusEntry(grid)) return;
  }
  document.querySelector<HTMLElement>('input[aria-label="검색"]')?.focus();
}
