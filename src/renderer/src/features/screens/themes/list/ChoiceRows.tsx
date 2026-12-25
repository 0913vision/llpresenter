import {takeRowEnter} from '@renderer/ui/lists/rowEnter';
import {isUnchangedSelectionMove} from '@core/common/selectionOrder';
import {useReflow} from '@renderer/ui/panels/useReflow';
import {
  openMenuFromKey,
  pointerMenuAnchor,
} from '@renderer/ui/menus/contextMenu';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  optionKeyTarget,
  useFocusOption,
  useRowRange,
  useShowSelected,
} from '@renderer/ui/lists/selection/useRowRange';
import type {Choice} from './choices';
import {ListRow} from '@renderer/ui/lists/ListRow';
import styles from './ChoiceRows.module.css';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';

const INITIAL_ROWS = 12;
const OVERSCAN = 4;

/**
 * Where `dragged` lands when dropped on row `id`: after it when the pointer
 * is in its lower half, before the row `before` (null at the end). Null when
 * it would stay where it is.
 */
function dropPlace(
  event: DragEvent<HTMLElement>,
  ids: readonly string[],
  {id, dragged}: {readonly id: string; readonly dragged: string},
): {readonly after: boolean; readonly before: string | null} | null {
  const rect = event.currentTarget.getBoundingClientRect();
  const after = event.clientY >= rect.top + rect.height / 2;
  const index = ids.indexOf(id) + (after ? 1 : 0);
  return isUnchangedSelectionMove(ids, new Set([dragged]), index)
    ? null
    : {after, before: ids[index] ?? null};
}

/** Windows long choice lists while keeping keyboard navigation over every row. */
export function ChoiceRows<T extends Choice>({
  choices,
  warnings,
  selected,
  focusCreated,
  inUse,
  modified,
  label,
  renaming,
  onSelect,
  onMenu,
  rowEnd,
  onMove,
  canMove,
  onRename,
  onDelete,
}: {
  readonly choices: readonly T[];
  readonly warnings?: ReadonlyMap<string, string>;
  readonly selected: string | undefined;
  readonly focusCreated?: string | null | undefined;
  readonly inUse: ReadonlySet<string>;
  readonly modified?: ReadonlySet<string> | undefined;
  readonly label: string;
  readonly renaming: {
    readonly id: string;
    readonly handlers: RenameContract;
  } | null;
  readonly onSelect: (id: string) => void;
  readonly onMenu?: (choice: T, anchor: MenuAnchor) => void;
  readonly rowEnd?: (choice: T) => ReactNode;
  readonly onMove?: (id: string, before: string | null) => void;
  readonly canMove?: (choice: T) => boolean;
  readonly onRename?: (choice: T) => void;
  readonly onDelete?: (choice: T) => void;
}): JSX.Element {
  const {viewport, start, end, view, measure, show, entryIndex} = useRowRange({
    count: choices.length,
    initialRows: INITIAL_ROWS,
    overscan: OVERSCAN,
  });
  useReflow(viewport, {
    ids: choices.map(choice => choice.id),
    selector: '[role="option"][data-value]',
    attribute: 'data-value',
    scope: label,
  });
  const focusLater = useFocusOption(viewport);
  const focusedCreation = useRef<string | null>(null);
  // NOTE(0913vision): Wait for modal cleanup and for the selected row to mount.
  useEffect(() => {
    if (focusCreated !== selected) focusedCreation.current = null;
    if (
      !selected ||
      focusCreated !== selected ||
      focusedCreation.current === selected
    ) {
      return;
    }
    const row = viewport.current?.querySelector<HTMLElement>(
      `[role="option"][data-value="${selected}"]`,
    );
    if (!row) return;
    row.focus({preventScroll: true});
    focusedCreation.current = selected;
  }, [focusCreated, selected, start, end, viewport]);
  const dragged = useRef<string | null>(null);
  const [drop, setDrop] = useState<{id: string; after: boolean} | null>(null);
  const selectedIndex = choices.findIndex(choice => choice.id === selected);
  useShowSelected(selectedIndex, view.row, show);
  const ids = choices.map(choice => choice.id);
  const navigate = (event: KeyboardEvent): void => {
    const selectedChoice = choices.find(choice => choice.id === selected);
    if (
      !textBoxHasKey(event.target) &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      selectedChoice &&
      event.key === 'Delete' &&
      onDelete
    ) {
      event.preventDefault();
      event.stopPropagation();
      onDelete(selectedChoice);
      return;
    }
    const target = optionKeyTarget(event, ids, selected);
    if (target === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    focusLater(target.id);
    show(target.index);
    onSelect(target.id);
  };
  return (
    <div
      ref={viewport}
      data-entry-index={entryIndex(selectedIndex)}
      className={styles.viewport}
      onScroll={() => {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement &&
          viewport.current?.contains(active)
        ) {
          active.blur();
        }
        measure();
      }}
      onKeyDownCapture={navigate}
    >
      <ListBox label={label} selected={selected} onSelect={onSelect}>
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${start})`}}
        />
        {choices.slice(start, end).map(choice => (
          <div
            key={choice.id}
            className={
              drop?.id === choice.id
                ? drop.after
                  ? styles.dropAfter
                  : styles.dropBefore
                : undefined
            }
            draggable={onMove !== undefined && (canMove?.(choice) ?? true)}
            onDragStart={event => {
              if (!onMove || canMove?.(choice) === false) return;
              dragged.current = choice.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', choice.id);
            }}
            onDragEnd={() => {
              dragged.current = null;
              setDrop(null);
            }}
            onDragOver={event => {
              if (dragged.current === null || canMove?.(choice) === false) {
                return;
              }
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              const place = dropPlace(event, ids, {
                id: choice.id,
                dragged: dragged.current,
              });
              setDrop(place === null ? null : {id: choice.id, ...place});
            }}
            onDrop={event => {
              if (
                !onMove ||
                dragged.current === null ||
                canMove?.(choice) === false
              ) {
                return;
              }
              event.preventDefault();
              const place = dropPlace(event, ids, {
                id: choice.id,
                dragged: dragged.current,
              });
              if (place !== null) onMove(dragged.current, place.before);
              dragged.current = null;
              setDrop(null);
            }}
            onContextMenu={event => {
              if (onMenu === undefined) return;
              event.preventDefault();
              onMenu(choice, pointerMenuAnchor(event));
            }}
            onDoubleClick={event => {
              if (onRename && !textBoxHasKey(event.target)) onSelect(choice.id);
            }}
            onKeyDownCapture={event => {
              if (!onRename) return;
              const action = takeRowEnter(event);
              if (action === 'rename') onRename(choice);
              if (action === 'open') onSelect(choice.id);
            }}
            onKeyDown={event => {
              if (onMenu !== undefined) {
                openMenuFromKey(event, anchor => onMenu(choice, anchor));
              }
            }}
          >
            <ListRow
              value={choice.id}
              title={choice.name}
              warning={warnings?.get(choice.id)}
              live={inUse.has(choice.id)}
              modified={modified?.has(choice.id)}
              end={rowEnd?.(choice)}
              rename={
                renaming?.id === choice.id ? renaming.handlers : undefined
              }
            />
          </div>
        ))}
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${choices.length - end})`}}
        />
      </ListBox>
    </div>
  );
}
