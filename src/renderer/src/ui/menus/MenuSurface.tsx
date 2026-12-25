import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode,
  type MouseEvent,
  type RefObject,
} from 'react';
import {placeFloating} from '../popups/floating';
import {lastInputWasKeyboard} from '../keys/inputModality';
import {openItemMenu, type MenuCloseReason} from './menuKeys';
import {
  isRunnable,
  hasCheckColumn,
  type MenuEntry,
  type MenuItem,
} from './menuModel';
import {
  MenuBlocks,
  MenuItemRow,
  MenuSearchField,
  type MenuSearch,
} from './MenuParts';
import {
  maxPopoverHeight,
  menuChainShift,
  placeSubmenu,
  type Point,
  type Size,
  viewportSize,
  WINDOW_EDGE,
} from '../popups/placement';
import {
  focusMenu,
  useMenuNavigation,
  type MenuNavigation,
} from './useMenuNavigation';
import styles from './Menu.module.css';

/** The contents, placement, and parent chain of one menu surface. */
export interface MenuSurfaceProps {
  readonly label: string;
  readonly entries: readonly MenuEntry[];
  readonly place: (size: Size) => Point;
  readonly onClose: (reason: MenuCloseReason) => void;
  readonly onBack?: (() => void) | undefined;
  readonly onPointerEnter?: (() => void) | undefined;
  readonly onPointerLeave?: (() => void) | undefined;
  readonly onKeyboardNavigate?: (() => void) | undefined;
  readonly search?: MenuSearch | undefined;
  readonly width?: number | string | undefined;
  readonly selectAnchor?: HTMLButtonElement | undefined;
  readonly minWidth?: number | undefined;
  readonly autoFocus: boolean;
  readonly footer?: ReactNode | undefined;
  readonly ancestors?: ReadonlyArray<RefObject<HTMLDivElement | null>>;
}

function fitSelect(element: HTMLElement, trigger: HTMLButtonElement): void {
  const box = trigger.getBoundingClientRect();
  const viewport = viewportSize();
  const below = viewport.height - box.bottom - WINDOW_EDGE;
  const above = box.top - WINDOW_EDGE;
  const flip = below < 5 * box.height + 1 && above > below;
  const direction = flip ? 'above' : 'below';
  trigger.dataset.selectDirection = direction;
  element.dataset.selectDirection = direction;
  const {style} = element;
  style.setProperty('--select-row-height', `${box.height}px`);
  const value = trigger.querySelector<HTMLElement>('[data-select-value]');
  const inset = value ? value.getBoundingClientRect().left - box.left : 0;
  style.setProperty('--select-text-inset', `${Math.max(0, inset - 1)}px`);
  style.minWidth = `${box.width}px`;
  style.maxWidth = `${viewport.width - box.left}px`;
  style.maxHeight = `${Math.max(0, Math.min(10 * box.height + 1, flip ? above : below))}px`;
  placeFloating(element, ({height}) => ({
    x: box.left,
    y: flip ? box.top - height : box.bottom,
  }));
}

/** Draws and fits a menu surface and its recursively opened submenus. */
export function MenuSurface(props: MenuSurfaceProps): JSX.Element {
  const {label, entries, place, onClose, onBack, search, autoFocus} = props;
  const baseId = useId();
  const surface = useRef<HTMLDivElement>(null);
  const blockedPointer = useRef(false);
  const [openedByKeyboard] = useState(lastInputWasKeyboard);
  const nav = useMenuNavigation({
    entries,
    searchValue: search?.value,
    surface,
    onClose,
    onBack,
    pointsFirst: autoFocus && (openedByKeyboard || search !== undefined),
  });
  const itemId = (index: number): string => `${baseId}-item-${index}`;
  const activeId = nav.pointed >= 0 ? itemId(nav.pointed) : undefined;

  useEffect(() => {
    if (autoFocus) focusMenu(surface.current);
  }, [autoFocus]);

  const fit = (element: HTMLElement): void => {
    if (props.selectAnchor) {
      fitSelect(element, props.selectAnchor);
      return;
    }
    element.style.maxHeight = `${maxPopoverHeight(viewportSize())}px`;
    placeFloating(element, place);
    if (!props.ancestors?.length) return;
    const chain = [
      ...(props.ancestors ?? []).flatMap(ref =>
        ref.current ? [ref.current] : [],
      ),
      element,
    ];
    const boxes = chain.map(menu => menu.getBoundingClientRect());
    const shift = menuChainShift(boxes, viewportSize());
    if (shift !== 0) {
      chain.forEach((menu, index) => {
        const box = boxes[index];
        if (box) {
          menu.style.left = `${box.left + shift}px`;
        }
      });
    }
  };
  const centered = useRef(false);
  useLayoutEffect(() => {
    if (!props.selectAnchor || centered.current) return;
    const current = surface.current?.querySelector<HTMLElement>(
      '[aria-checked="true"]',
    );
    const list = current?.parentElement;
    if (!current || !list) return;
    centered.current = true;
    list.scrollTop = Math.max(
      0,
      current.offsetTop - (list.clientHeight - current.offsetHeight) / 2,
    );
  }, [entries, props.selectAnchor]);
  const refit = useEffectEvent(() => {
    if (surface.current !== null) fit(surface.current);
  });
  useEffect(() => {
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, []);

  const renderItem = (item: MenuItem, iconColumn: boolean): JSX.Element => {
    const index = nav.items.indexOf(item);
    return (
      <MenuItemRow
        key={item.id}
        item={
          nav.renaming && item.rename === undefined
            ? {...item, disabled: true, title: '이름 바꾸는 중'}
            : item
        }
        id={itemId(index)}
        iconColumn={iconColumn}
        pointed={!nav.renaming && index === nav.pointed}
        pointedByKeyboard={nav.pointedByKeyboard}
        expanded={nav.submenu?.index === index}
        submenuHighlighted={nav.pointed < 0 || nav.pointed === index}
        elementRef={element => {
          nav.itemElements.current[index] = element;
        }}
        onPoint={() => nav.hover(index)}
        onLeave={nav.leave}
        onRun={() => nav.run(index)}
      />
    );
  };
  const style: CSSProperties = {width: props.width, minWidth: props.minWidth};
  const isRenameTarget = (target: EventTarget): boolean =>
    target instanceof Element && target.closest('[data-renaming]') !== null;
  const commitRename = (): void => {
    const field = surface.current?.querySelector<HTMLElement>(
      '[data-renaming] input',
    );
    field?.blur();
    field?.focus();
  };
  const consumeClick = (event: MouseEvent<HTMLDivElement>): void => {
    if (
      !blockedPointer.current &&
      (!nav.renaming || isRenameTarget(event.target))
    ) {
      return;
    }
    blockedPointer.current = false;
    event.preventDefault();
    event.stopPropagation();
    if (nav.renaming) commitRename();
  };

  return (
    <>
      <div
        ref={element => {
          surface.current = element;
          if (element !== null) fit(element);
        }}
        id={baseId}
        role="menu"
        aria-label={label}
        aria-activedescendant={search === undefined ? activeId : undefined}
        tabIndex={-1}
        className={styles.menu}
        data-select-list={props.selectAnchor ? '' : undefined}
        data-check-column={hasCheckColumn(entries) ? 'true' : 'false'}
        style={style}
        onPointerDownCapture={event => {
          blockedPointer.current = false;
          if (!nav.renaming || isRenameTarget(event.target)) return;
          blockedPointer.current = true;
          event.preventDefault();
          event.stopPropagation();
          commitRename();
        }}
        onClickCapture={consumeClick}
        onContextMenuCapture={consumeClick}
        onKeyDown={event => {
          if (nav.renaming) return;
          if (
            openItemMenu(
              event,
              nav.items[nav.pointed],
              nav.itemElements.current[nav.pointed],
            )
          ) {
            event.preventDefault();
            event.stopPropagation();
          } else {
            nav.onKeyDown(event);
          }
          if (event.defaultPrevented) props.onKeyboardNavigate?.();
        }}
        onPointerEnter={() => {
          focusMenu(surface.current);
          props.onPointerEnter?.();
        }}
        onPointerLeave={() => {
          nav.leave();
          props.onPointerLeave?.();
        }}
        onPointerMove={event => {
          if (
            event.target instanceof Element &&
            !event.target.closest('[role^="menuitem"]')
          ) {
            nav.leave();
          }
        }}
      >
        {search === undefined ? null : (
          <MenuSearchField
            search={search}
            menuId={baseId}
            activeId={activeId}
            pointedId={nav.items[nav.pointed]?.id}
          />
        )}
        <MenuBlocks entries={entries} baseId={baseId} renderItem={renderItem} />
        {props.footer}
      </div>
      <Submenu
        nav={nav}
        parent={surface}
        ancestors={props.ancestors ?? []}
        onClose={onClose}
        onKeepOpen={() => {
          nav.keepSubmenuOpen();
          props.onPointerEnter?.();
        }}
        onLeave={() => {
          nav.leave();
          props.onPointerLeave?.();
        }}
        onKeyboardNavigate={() => {
          nav.keepSubmenuForKeyboard();
          props.onKeyboardNavigate?.();
        }}
      />
    </>
  );
}

function Submenu({
  nav,
  parent,
  ancestors,
  onClose,
  onKeepOpen,
  onLeave,
  onKeyboardNavigate,
}: {
  readonly nav: MenuNavigation;
  readonly parent: RefObject<HTMLDivElement | null>;
  readonly ancestors: ReadonlyArray<RefObject<HTMLDivElement | null>>;
  readonly onClose: (reason: MenuCloseReason) => void;
  readonly onKeepOpen: () => void;
  readonly onLeave: () => void;
  readonly onKeyboardNavigate: () => void;
}): JSX.Element | null {
  const {submenu} = nav;
  const item = submenu === null ? undefined : nav.items[submenu.index];
  const entries = useMemo(
    () =>
      isRunnable(item) ? (item.submenu ?? item.loadSubmenu?.()) : undefined,
    [item],
  );
  if (submenu === null) return null;
  const element = nav.itemElements.current[submenu.index];
  if (
    item === undefined ||
    entries === undefined ||
    element === null ||
    element === undefined
  ) {
    return null;
  }
  const place = (size: Size): Point => {
    const itemBox = element.getBoundingClientRect();
    const menuBox = parent.current?.getBoundingClientRect() ?? itemBox;
    const boxes = ancestors.flatMap(ref =>
      ref.current ? [ref.current.getBoundingClientRect()] : [],
    );
    return placeSubmenu(
      {item: itemBox, menu: menuBox, ancestors: boxes},
      size,
      viewportSize(),
    );
  };
  return (
    <MenuSurface
      label={item.label}
      entries={entries}
      place={place}
      onClose={onClose}
      onBack={nav.closeSubmenu}
      onPointerEnter={onKeepOpen}
      onPointerLeave={onLeave}
      onKeyboardNavigate={onKeyboardNavigate}
      autoFocus={submenu.takesFocus}
      ancestors={[...ancestors, parent]}
    />
  );
}
