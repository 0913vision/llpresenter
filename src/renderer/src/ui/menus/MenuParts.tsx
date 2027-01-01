import {labelInk} from '@renderer/ui/labels/labelInk';
import {singleLineName} from '@core/common/singleLineName';
import {useShortcutText} from '../keys/commandBindings';
import {pointerMenuAnchor} from '@renderer/ui/menus/contextMenu';
import {useEffect, useEffectEvent, useRef, type JSX} from 'react';
import {useTypedValue} from '../fields/typedValue';
import {Icon} from '../Icon';
import {
  hasIconColumn,
  hasSubmenu as hasMenuSubmenu,
  menuBlocks,
  menuItemRole,
  type MenuEntry,
  type MenuItem,
} from './menuModel';
import {ariaShortcut, titleTooltip, useTooltip} from '../popups/Tooltip';
import {DelayedBusyMark} from '../tiles/BusyMark';
import {isTruncated} from '../text/TruncatedText';
import styles from './Menu.module.css';
import {
  useInputCompletion,
  type InputCompletion,
} from '../fields/useInputCompletion';
import {useFieldReason} from '../fields/fieldFrame';
import {NameField} from '../lists/ListRow';

const ICON_SIZE = 18;
const CHECK_SIZE = 16;
const CHEVRON_SIZE = 16;
const SEARCH_ICON_SIZE = 16;
const SEARCH_PLACEHOLDER = '검색';

/** A search field at the top of the menu; the caller filters the entries. */
export interface MenuSearch {
  readonly value: string;
  /** A one-time request to focus the search and point to a result by ID. */
  readonly point?: {readonly id: string} | undefined;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string | undefined;
  readonly invalidReason?: string | undefined;
  readonly maxLength?: number | undefined;
  readonly complete?:
    | ((
        start: number,
        end: number,
        pointedId: string | undefined,
      ) => InputCompletion | null)
    | undefined;
}

/** The check mark in the left padding of a current or turned-on item. */
export function MenuCheck(): JSX.Element {
  return (
    <span className={styles.lead}>
      <Icon name="check" size={CHECK_SIZE} />
    </span>
  );
}

export interface MenuItemRowProps {
  readonly item: MenuItem;
  readonly id: string;
  /** Draws the icon column, empty when this item has no icon. */
  readonly iconColumn: boolean;
  readonly pointed: boolean;
  /**
   * Whether the keyboard moved to this row: a disabled row then shows a light
   * fill and its reason, which the pointer gets by hovering it.
   */
  readonly pointedByKeyboard?: boolean | undefined;
  /** Whether the submenu of this item is open. */
  readonly expanded: boolean;
  readonly submenuHighlighted?: boolean | undefined;
  readonly elementRef: (element: HTMLDivElement | null) => void;
  readonly onPoint: () => void;
  readonly onLeave: () => void;
  readonly onRun: () => void;
}

/**
 * One 28px item: check mark in the left padding, icon column, swatch, name,
 * extra info, submenu arrow.
 */
export function MenuItemRow({
  item,
  id,
  iconColumn,
  pointed,
  pointedByKeyboard = false,
  expanded,
  submenuHighlighted = expanded,
  elementRef,
  onPoint,
  onLeave,
  onRun,
}: MenuItemRowProps): JSX.Element {
  const shortcut = useShortcutText(item.command);
  const meta = item.command === undefined ? item.meta : shortcut;
  const key = meta === 'Enter' || meta === 'Ctrl Enter' ? meta : shortcut;
  const label = useRef<HTMLSpanElement>(null);
  const fullLabel = item.showTruncatedLabel && item.title === undefined;
  const {targetProps, tooltip, show, hide} = useTooltip(
    titleTooltip(fullLabel ? singleLineName(item.label) : item.title),
  );
  const row = useRef<HTMLDivElement>(null);
  const keyOnOff = pointed && pointedByKeyboard && item.disabled === true;
  const showReason = useEffectEvent((shown: boolean): void => {
    if (shown && row.current !== null) show(row.current);
    else hide();
  });
  useEffect(() => {
    if (!keyOnOff) return undefined;
    showReason(true);
    return () => showReason(false);
  }, [keyOnOff]);
  const finishRename = (): void => {
    item.rename?.onClose();
    const menu = row.current?.closest<HTMLElement>('[role="menu"]');
    (menu?.querySelector<HTMLElement>('[role="combobox"]') ?? menu)?.focus();
  };
  const hasSubmenu = hasMenuSubmenu(item);
  return (
    <div
      {...targetProps}
      ref={element => {
        row.current = element;
        elementRef(element);
      }}
      id={id}
      role={menuItemRole(item)}
      aria-keyshortcuts={key === undefined ? undefined : ariaShortcut(key)}
      aria-checked={
        item.check === undefined ? undefined : item.checked === true
      }
      aria-label={item.label === item.busyLabel ? item.label : undefined}
      aria-disabled={item.disabled === true ? true : undefined}
      aria-haspopup={hasSubmenu ? 'menu' : undefined}
      aria-expanded={hasSubmenu ? expanded : undefined}
      data-pointed={pointed}
      data-key-pointed={keyOnOff || undefined}
      data-submenu-highlighted={expanded && submenuHighlighted}
      className={styles.item}
      onPointerEnter={event => {
        if (
          fullLabel &&
          (label.current === null || !isTruncated(label.current))
        ) {
          return;
        }
        targetProps.onPointerEnter(event);
      }}
      onPointerMove={onPoint}
      onPointerLeave={event => {
        targetProps.onPointerLeave(event);
        onLeave();
      }}
      onClick={item.rename === undefined ? onRun : undefined}
      onContextMenu={event => {
        if (item.onMenu === undefined || item.rename !== undefined) return;
        event.preventDefault();
        event.stopPropagation();
        item.onMenu(pointerMenuAnchor(event));
      }}
    >
      {item.checked === true ? <MenuCheck /> : null}
      {iconColumn ? (
        <span className={styles.icon}>
          {item.icon === undefined ? null : (
            <Icon name={item.icon} size={ICON_SIZE} />
          )}
        </span>
      ) : null}
      {item.preview === undefined ? null : (
        <span aria-hidden="true" className={styles.preview}>
          {item.preview}
        </span>
      )}
      {item.swatch === undefined ? null : (
        <span
          className={styles.swatch}
          data-color={item.swatch}
          style={{backgroundColor: labelInk(item.swatch)['--label-fill']}}
        />
      )}
      <span
        ref={label}
        className={styles.label}
        data-renaming={item.rename !== undefined || undefined}
      >
        {item.rename === undefined ? (
          item.label === item.busyLabel ? null : (
            singleLineName(item.label)
          )
        ) : (
          <NameField
            label={item.label}
            rename={{
              ...item.rename,
              onClose: finishRename,
            }}
          />
        )}
      </span>
      {item.busyLabel === undefined ? null : (
        <DelayedBusyMark label={item.busyLabel} />
      )}
      {meta === undefined ? null : (
        <span
          className={styles.meta}
          aria-hidden={key !== undefined || undefined}
        >
          {meta}
        </span>
      )}
      {hasSubmenu ? (
        <Icon name="right" size={CHEVRON_SIZE} className={styles.chevron} />
      ) : null}
      {tooltip}
    </div>
  );
}

/** The search field at the top of a menu; focus stays in it. */
export function MenuSearchField({
  search,
  menuId,
  activeId,
  pointedId,
}: {
  readonly search: MenuSearch;
  readonly menuId: string;
  readonly activeId: string | undefined;
  readonly pointedId?: string | undefined;
}): JSX.Element {
  const placeholder = search.placeholder ?? SEARCH_PLACEHOLDER;
  // NOTE(0913vision): Before the completion, whose caret placement must run
  // after a completed value is written into the box.
  const box = useRef<HTMLInputElement>(null);
  const shown = useTypedValue(box, search.value);
  const complete = useInputCompletion(search.onChange);
  const reason = useFieldReason({
    invalid: search.invalidReason !== undefined,
    reason: search.invalidReason,
    describedBy: undefined,
    title: undefined,
  });
  const {targetProps, tooltip} = useTooltip(titleTooltip(reason.tooltip));
  return (
    <>
      <label
        {...targetProps}
        className={styles.search}
        data-invalid={search.invalidReason ? true : undefined}
      >
        <Icon name="search" size={SEARCH_ICON_SIZE} />
        <input
          className={styles.searchInput}
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={menuId}
          aria-activedescendant={activeId}
          aria-label={placeholder}
          placeholder={placeholder}
          ref={box}
          defaultValue={shown.initial}
          maxLength={search.maxLength}
          aria-invalid={search.invalidReason ? true : undefined}
          aria-describedby={reason.describedBy}
          onChange={event => {
            search.onChange(event.target.value);
            shown.typed(event.target.value);
          }}
          onKeyDown={event => {
            if (event.key === 'Tab') {
              complete(
                event,
                search.complete?.(
                  event.currentTarget.selectionStart ?? search.value.length,
                  event.currentTarget.selectionEnd ?? search.value.length,
                  pointedId,
                ) ?? null,
              );
            }
          }}
        />
      </label>
      {reason.element}
      {tooltip}
    </>
  );
}

/** The scrolling item area: items, dividers, and named groups. */
export function MenuBlocks({
  entries,
  baseId,
  renderItem,
}: {
  readonly entries: readonly MenuEntry[];
  readonly baseId: string;
  readonly renderItem: (item: MenuItem, iconColumn: boolean) => JSX.Element;
}): JSX.Element {
  const iconColumn = hasIconColumn(entries);
  const render = (items: readonly MenuItem[]): JSX.Element[] => {
    return items.map(item => renderItem(item, iconColumn));
  };
  return (
    <div className={styles.scroll}>
      {menuBlocks(entries).map(block => {
        switch (block.kind) {
          case 'separator':
            return (
              <div
                key={block.id}
                role="separator"
                className={styles.separator}
              />
            );
          case 'group': {
            const labelId = `${baseId}-${block.id}`;
            return (
              <div key={block.id} role="group" aria-labelledby={labelId}>
                <div id={labelId} className={styles.group}>
                  {singleLineName(block.label)}
                </div>
                {render(block.items)}
              </div>
            );
          }
          case 'items':
            return render(block.items);
        }
      })}
    </div>
  );
}
