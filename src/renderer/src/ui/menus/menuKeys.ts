import type {KeyboardEvent} from 'react';
import {isComposing} from '../fields/ime';
import {hasModifier} from '../keys/modifierKeys';
import {dropKeyContextMenu, isContextMenuKey} from './contextMenu';
import {
  movePointer,
  isRunnable,
  hasSubmenu,
  typeaheadTarget,
  type MenuItem,
  type MenuMove,
} from './menuModel';

/** Why a menu closed: an item ran, Esc, a click outside, or Tab. */
export type MenuCloseReason = 'select' | 'escape' | 'outside' | 'tab';

/** What a key in a menu can do. */
export interface MenuKeyActions {
  readonly items: readonly MenuItem[];
  readonly enabledOnly?: boolean | undefined;
  readonly pointed: number;
  readonly pointTo: (index: number) => void;
  readonly run: (index: number) => void;
  /**
   * Closes the submenu this menu has open, also one the pointer opened while
   * focus stayed here; `undefined` while none is open.
   */
  readonly closeChild: (() => void) | undefined;
  /** Closes only this submenu; `undefined` in a top-level menu. */
  readonly onBack: (() => void) | undefined;
  readonly onClose: (reason: MenuCloseReason) => void;
}

const keyMoves: Readonly<Record<string, MenuMove>> = {
  ArrowDown: 'next',
  ArrowUp: 'previous',
  Home: 'first',
  End: 'last',
};

function isPrintable(event: KeyboardEvent): boolean {
  return (
    event.key.length === 1 &&
    event.key !== ' ' &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.metaKey
  );
}

function isCaretMove(move: MenuMove, inField: boolean): boolean {
  return inField && (move === 'first' || move === 'last');
}

function closeOneLevel({
  closeChild,
  onBack,
  onClose,
}: Pick<MenuKeyActions, 'closeChild' | 'onBack' | 'onClose'>): void {
  if (closeChild !== undefined) closeChild();
  else if (onBack !== undefined) onBack();
  else onClose('escape');
}

/**
 * Handles one key in a menu and reports whether the menu used it. In the
 * search field, keys that edit text stay with the field, and keys of an IME
 * composition stay with the IME.
 */
export function handleMenuKey(
  event: KeyboardEvent,
  actions: MenuKeyActions,
): boolean {
  if (isComposing(event)) return false;
  const {items, pointed, pointTo, run, closeChild, onBack, onClose} = actions;
  const inField = event.target instanceof HTMLInputElement;
  const move = keyMoves[event.key];
  if (
    hasModifier(event) &&
    (move !== undefined ||
      ['Enter', ' ', 'ArrowRight', 'ArrowLeft', 'Escape'].includes(event.key))
  ) {
    return false;
  }
  if (move !== undefined && !isCaretMove(move, inField)) {
    if (actions.enabledOnly) {
      const enabled = items.filter(isRunnable);
      const current = enabled.findIndex(item => item === items[pointed]);
      const next = enabled[movePointer(enabled.length, current, move)];
      if (next !== undefined) pointTo(items.indexOf(next));
    } else {
      pointTo(movePointer(items.length, pointed, move));
    }
    return true;
  }
  switch (event.key) {
    case 'Enter':
      run(pointed);
      return true;
    case ' ':
      if (inField) return false;
      run(pointed);
      return true;
    case 'ArrowRight':
      if (inField || !hasSubmenu(items[pointed])) return false;
      run(pointed);
      return true;
    case 'ArrowLeft':
      if (inField || onBack === undefined) return false;
      onBack();
      return true;
    case 'Escape':
      closeOneLevel({closeChild, onBack, onClose});
      return true;
    case 'Tab':
      onClose('tab');
      return true;
    default: {
      if (inField || !isPrintable(event)) return false;
      const target = typeaheadTarget(items, pointed, event.key);
      if (target >= 0) pointTo(target);
      return true;
    }
  }
}

/**
 * Opens the right-click menu of the pointed menu row when the Menu key is
 * pressed on it, and returns whether it took the key.
 */
export function openItemMenu(
  event: KeyboardEvent,
  item: MenuItem | undefined,
  element: HTMLElement | null | undefined,
): boolean {
  if (!item?.onMenu || !element) return false;
  // NOTE(0913vision): Menu search owns focus while its active row receives
  // the context command. Ordinary text fields keep their own context keys.
  const target =
    event.target instanceof HTMLInputElement &&
    event.target.getAttribute('role') === 'combobox'
      ? element
      : event.target;
  if (!isContextMenuKey({...event, target})) return false;
  dropKeyContextMenu();
  item.onMenu({kind: 'element', element, target: element});
  return true;
}
