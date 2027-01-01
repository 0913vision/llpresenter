import type {ReactNode} from 'react';
import type {Point} from '../popups/placement';
import type {LabelColor} from '@core/labels';
import type {RenameContract} from '../fields/renameContract';

/** Where a menu opens: below a button, or at the pointer (right-click). */
export type MenuAnchor = (
  | {readonly kind: 'element'; readonly element: HTMLElement}
  | {readonly kind: 'point'; readonly point: Point}
) & {
  readonly target?: HTMLElement | undefined;
  /** The list behind a right click on blank space, without a row to mark. */
  readonly focusTarget?: HTMLElement | undefined;
  readonly targets?: readonly HTMLElement[] | undefined;
};

/** How an item that can be on reports it: one of several, or on and off. */
export type MenuCheckKind = 'radio' | 'checkbox';

/** A command, a choice, or the parent of a submenu. */
interface MenuItemContent {
  readonly kind: 'item';
  readonly id: string;
  readonly label: string;
  /** Shows the full label on hover when it is cut off. */
  readonly showTruncatedLabel?: boolean | undefined;
  readonly contextGroup?:
    'default' | 'settings' | 'clipboard' | 'library' | 'hide' | 'delete';
  /** An 18px icon before the name. */
  readonly icon?: string | undefined;
  /** A noninteractive preview before the name, such as a monitor arrangement. */
  readonly preview?: ReactNode | undefined;
  /** A date or a shortcut at the right end, such as `Ctrl Z`. */
  readonly meta?: string | undefined;
  readonly busyLabel?: string | undefined;
  readonly command?: string | undefined;
  /** Makes it a choice; `checked` puts a check mark in the left padding. */
  readonly check?: MenuCheckKind | undefined;
  readonly checked?: boolean | undefined;
  /** An 이름표 color swatch before the name. */
  readonly swatch?: LabelColor | undefined;
  /** A delete item; it keeps the normal text color. */
  readonly danger?: boolean | undefined;
  readonly submenu?: readonly MenuEntry[] | undefined;
  /** Builds choices only while this submenu is open. */
  readonly loadSubmenu?: (() => readonly MenuEntry[]) | undefined;
  readonly onSelect?: (() => void) | undefined;
  readonly onMenu?: ((anchor: MenuAnchor) => void) | undefined;
  readonly rename?: RenameContract | undefined;
  /** Keeps the menu open after the item runs, as a mode switch does. */
  readonly keepsOpen?: boolean | undefined;
}

/**
 * Whether a menu row can run, and the reason its tooltip gives when it can't.
 */
export type MenuAvailability =
  | {readonly disabled?: false | undefined; readonly title?: string | undefined}
  | {readonly disabled: boolean; readonly title: string};

/** A menu row that runs a command. */
export type MenuItem = MenuItemContent & MenuAvailability;

/** Derives unavailable menu state and its tooltip from the same reason. */
export function menuAvailability(reason: string | undefined): MenuAvailability {
  return reason === undefined
    ? {disabled: false}
    : {disabled: true, title: reason};
}

/** A line between two groups of rows. */
export interface MenuSeparator {
  readonly kind: 'separator';
  readonly id: string;
}

/** A heading over a group of rows. */
export interface MenuGroupLabel {
  readonly kind: 'group';
  readonly id: string;
  readonly label: string;
}

/** One entry of a menu: a row, a line, or a heading. */
export type MenuEntry = MenuItem | MenuSeparator | MenuGroupLabel;

/** The entries of a menu that the pointer and the arrow keys can reach. */
export function menuItems(entries: readonly MenuEntry[]): readonly MenuItem[] {
  return entries.filter((entry): entry is MenuItem => entry.kind === 'item');
}

/** Whether a row opens eager or deferred choices. */
export function hasSubmenu(item: MenuItem | undefined): boolean {
  return item?.submenu !== undefined || item?.loadSubmenu !== undefined;
}

/**
 * Whether the items in a menu line up behind an icon column,
 * because at least one of them has an icon. Check marks sit in the left
 * padding and never need a column.
 */
export function hasIconColumn(entries: readonly MenuEntry[]): boolean {
  return entries.some(
    entry => entry.kind === 'item' && entry.icon !== undefined,
  );
}

/**
 * Whether any row can be checked, which makes the menu keep its check column.
 */
export function hasCheckColumn(entries: readonly MenuEntry[]): boolean {
  return menuItems(entries).some(item => item.check !== undefined);
}

/** A move of the pointed item within a menu. */
export type MenuMove = 'next' | 'previous' | 'first' | 'last';

/**
 * The index a move lands on, wrapping around the ends. Disabled items can be
 * pointed to; they just don't run. Returns -1 for an empty menu.
 */
export function movePointer(
  count: number,
  from: number,
  move: MenuMove,
): number {
  if (count === 0) return -1;
  switch (move) {
    case 'next':
      return from < 0 ? 0 : (from + 1) % count;
    case 'previous':
      return from < 0 ? count - 1 : (from - 1 + count) % count;
    case 'first':
      return 0;
    case 'last':
      return count - 1;
  }
}

/**
 * The row a menu points to when it opens from the keyboard or its search
 * changes: the first one that can run, so a row that is off never shows as
 * chosen before the operator moves to it; -1 when none can run.
 */
export function firstRunnable(items: readonly MenuItem[]): number {
  return items.findIndex(isRunnable);
}

/**
 * The next item, after the pointed one, whose name starts with the typed
 * character, or -1 when none does.
 */
export function typeaheadTarget(
  items: readonly MenuItem[],
  from: number,
  typed: string,
): number {
  const key = typed.toLocaleLowerCase();
  for (let step = 1; step <= items.length; step++) {
    const index = (from + step + items.length) % items.length;
    if (items[index]?.label.toLocaleLowerCase().startsWith(key) === true) {
      return index;
    }
  }
  return -1;
}

/** The ARIA role of an item. */
export function menuItemRole(
  item: MenuItem,
): 'menuitem' | 'menuitemradio' | 'menuitemcheckbox' {
  switch (item.check) {
    case undefined:
      return 'menuitem';
    case 'radio':
      return 'menuitemradio';
    case 'checkbox':
      return 'menuitemcheckbox';
  }
}

/** Whether an item does something when it runs. */
export function isRunnable(item: MenuItem | undefined): item is MenuItem {
  return item !== undefined && item.disabled !== true;
}

/** A run of entries drawn together: a divider, a named group, or items. */
export type MenuBlock =
  | {readonly kind: 'separator'; readonly id: string}
  | {
      readonly kind: 'group';
      readonly id: string;
      readonly label: string;
      readonly items: readonly MenuItem[];
    }
  | {
      readonly kind: 'items';
      readonly id: string;
      readonly items: readonly MenuItem[];
    };

/**
 * Splits entries into blocks. A group name takes the items after it, up to
 * the next divider or group name.
 */
export function menuBlocks(
  entries: readonly MenuEntry[],
): readonly MenuBlock[] {
  const blocks: MenuBlock[] = [];
  let open: {id: string; label: string | undefined; items: MenuItem[]} | null =
    null;
  const close = (): void => {
    if (open === null) return;
    blocks.push(
      open.label === undefined
        ? {kind: 'items', id: open.id, items: open.items}
        : {kind: 'group', id: open.id, label: open.label, items: open.items},
    );
    open = null;
  };
  for (const entry of entries) {
    switch (entry.kind) {
      case 'separator':
        close();
        blocks.push(entry);
        break;
      case 'group':
        close();
        open = {id: entry.id, label: entry.label, items: []};
        break;
      case 'item':
        open ??= {id: entry.id, label: undefined, items: []};
        open.items.push(entry);
        break;
    }
  }
  close();
  return blocks;
}
