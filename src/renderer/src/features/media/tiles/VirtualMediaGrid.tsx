import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEventHandler,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {MediaGrid} from '@renderer/ui/tiles/MediaTile';
import {isComposing} from '@renderer/ui/fields/ime';
import styles from './MediaView.module.css';
import {mediaGridLayout} from './mediaGridLayout';
import {useReflow} from '@renderer/ui/panels/useReflow';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {textBoxHasKey} from '@renderer/ui/fields/textEntry';

/** The rows mounted beyond the visible ones, above and below. */
export const OVERSCAN_ROWS = 1;

/** The rows mounted before the viewport has been measured. */
export const INITIAL_ROWS = 3;

const OPTION = '[role="option"]';

interface Measure {
  readonly width: number;
  readonly height: number;
  readonly xGap: number;
  readonly yGap: number;
  readonly nameGap: number;
  readonly inset: number;
  readonly listHeight: number;
}

const UNMEASURED: Measure = {
  width: 0,
  height: 0,
  xGap: 0,
  yGap: 0,
  nameGap: 0,
  inset: 0,
  listHeight: 56,
};

interface WindowStyle extends CSSProperties {
  readonly '--grid-top': string;
}

function reveal(
  node: HTMLElement,
  index: number,
  {
    columns,
    stride,
    inset,
  }: {
    readonly columns: number;
    readonly stride: number;
    readonly inset: number;
  },
): number {
  const top = Math.floor(index / columns) * stride + inset;
  if (top < node.scrollTop) node.scrollTop = top;
  else if (top + stride > node.scrollTop + node.clientHeight) {
    node.scrollTop = Math.max(0, top + stride - node.clientHeight);
  }
  return node.scrollTop;
}

function useMeasure(viewport: RefObject<HTMLDivElement | null>): Measure {
  const [measure, setMeasure] = useState(UNMEASURED);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (node === null || typeof ResizeObserver === 'undefined') return;
    const read = (): void => {
      const css = getComputedStyle(node);
      const px = (name: string): number =>
        Number.parseFloat(css.getPropertyValue(name)) || 0;
      setMeasure({
        width: node.clientWidth - px('padding-left') - px('padding-right'),
        height: node.clientHeight,
        xGap: px('--space-12'),
        yGap: px('--space-16'),
        nameGap: px('--space-8'),
        inset: px('padding-top'),
        listHeight: px('--size-toolbar') || 56,
      });
    };
    const observer = new ResizeObserver(read);
    observer.observe(node);
    read();
    return () => observer.disconnect();
  }, [viewport]);
  return measure;
}

export interface VirtualMediaGridProps {
  readonly workspace?: 'show' | 'prep';
  /** The list name for assistive technology, such as 모든 미디어. */
  readonly label: string;
  readonly count: number;
  readonly ids?: readonly string[] | undefined;
  readonly columns: number;
  readonly view?: 'grid' | 'list';
  /** Automatic size may add columns so a whole tile fits the viewport. */
  readonly fitHeight?: boolean;
  readonly selected: number | undefined;
  readonly viewportRef?: RefObject<HTMLDivElement | null>;
  readonly historyReveal?: {readonly id: string | null} | undefined;
  /** Read-only grids move focus without changing selection. */
  readonly arrowsMove?: 'selection' | 'focus';
  readonly onSelect: (index: number) => void;
  readonly onActivate: (index: number) => void;
  /** A click with Shift or Ctrl, which selects and does nothing else. */
  readonly onPick?: ((index: number, range: boolean) => void) | undefined;
  readonly onOutput: (index: number) => void;
  readonly onMenu: (index: number, anchor: MenuAnchor) => void;
  /** The tile at an index of the whole list. */
  readonly tile: (index: number) => ReactNode;
  readonly onDragOver?: DragEventHandler<HTMLDivElement>;
  readonly onDrop?: DragEventHandler<HTMLDivElement>;
}

/**
 * The media grid, mounting only the rows in view and {@link OVERSCAN_ROWS}
 * on each side, so a long list costs a few rows of tiles and thumbnails. The
 * arrow keys, Home, and End still reach every tile, scrolling it into view.
 */
export function VirtualMediaGrid({
  label,
  count,
  ids = [],
  columns: requestedColumns,
  view = 'grid',
  fitHeight = false,
  selected,
  historyReveal,
  viewportRef,
  arrowsMove = 'selection',
  onSelect,
  onActivate,
  onPick,
  onOutput,
  onMenu,
  tile,
  onDragOver,
  onDrop,
  workspace = 'prep',
}: VirtualMediaGridProps): JSX.Element {
  const localViewport = useRef<HTMLDivElement>(null);
  const viewport = viewportRef ?? localViewport;
  const focusNext = useRef<{
    index: number;
    id?: string | undefined;
    current: () => boolean;
  } | null>(null);
  const measure = useMeasure(viewport);
  const [scrollTop, setScrollTop] = useState(0);
  const grid = mediaGridLayout({
    columns: requestedColumns,
    fitHeight,
    ...measure,
  });
  const {columns, stride} =
    view === 'list'
      ? {columns: 1, stride: measure.listHeight + measure.yGap}
      : grid;
  const rows = Math.ceil(count / columns);
  const visible =
    measure.height > 0 ? Math.ceil(measure.height / stride) : INITIAL_ROWS;
  const firstRow = Math.max(
    0,
    Math.min(
      Math.floor(Math.max(0, scrollTop - measure.inset) / stride) -
        OVERSCAN_ROWS,
      rows - visible,
    ),
  );
  const start = firstRow * columns;
  const end = Math.min(
    count,
    (firstRow + visible + OVERSCAN_ROWS * 2) * columns,
  );
  useLayoutEffect(() => {
    viewport.current
      ?.querySelectorAll<HTMLElement>(OPTION)
      .forEach((option, local) => {
        const id = ids[start + local];
        if (id === undefined) option.removeAttribute('data-reflow-id');
        else option.setAttribute('data-reflow-id', id);
      });
  });
  useReflow(viewport, {
    ids,
    selector: '[data-reflow-id]',
    attribute: 'data-reflow-id',
    scope: label,
  });
  useLayoutEffect(() => {
    const node = viewport.current;
    if (node !== null && selected !== undefined) {
      reveal(node, selected, {columns, stride, inset: measure.inset});
    }
  }, [viewport, selected, columns, stride, measure.inset]);
  const previousReveal = useRef<typeof historyReveal>(undefined);
  useLayoutEffect(() => {
    if (!historyReveal || previousReveal.current === historyReveal) return;
    // NOTE(0913vision): Consecutive deletes often leave the next tile at the
    // same index. Wait for the requested identity and its selection to agree.
    const selectedId = selected === undefined ? null : ids[selected];
    if (historyReveal.id !== selectedId) return;
    previousReveal.current = historyReveal;
    if (textBoxHasKey(document.activeElement)) return;
    focusNext.current =
      selected === undefined
        ? null
        : {
            index: selected,
            id: historyReveal.id ?? undefined,
            current: historyFocusRequest(),
          };
    if (selected === undefined) {
      const grid =
        viewport.current?.querySelector<HTMLElement>('[role="listbox"]');
      (count === 0 ? grid : viewport.current)?.focus({preventScroll: true});
    }
  }, [count, historyReveal, ids, selected, viewport]);
  useLayoutEffect(() => {
    const request = focusNext.current;
    if (!request) return;
    if (!request.current() || textBoxHasKey(document.activeElement)) {
      focusNext.current = null;
      return;
    }
    const target = request.index;
    if (target < start || target >= end) return;
    const options = viewport.current?.querySelectorAll<HTMLElement>(OPTION);
    const option = options?.[target - start];
    if (!option) return;
    if (request.id !== undefined && option.dataset['reflowId'] !== request.id) {
      return;
    }
    option.focus({preventScroll: true});
    if (document.activeElement === option) focusNext.current = null;
  }, [start, end, selected, historyReveal, ids, viewport]);
  const navigate = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      textBoxHasKey(event.target) ||
      isComposing(event) ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    ) {
      return;
    }
    const node = viewport.current;
    const option =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>(OPTION)
        : null;
    if (node === null || option === null) return;
    const options = [...node.querySelectorAll<HTMLElement>(OPTION)];
    const local = options.indexOf(option);
    const current = start + local;
    const moves: Readonly<Record<string, number>> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current - columns,
      ArrowDown: current + columns,
      Home: 0,
      End: count - 1,
    };
    const proposed = moves[event.key];
    if (proposed === undefined || local < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = Math.max(0, Math.min(count - 1, proposed));
    const target = options[next - start];
    focusNext.current =
      target === undefined
        ? {index: next, current: historyFocusRequest()}
        : null;
    setScrollTop(reveal(node, next, {columns, stride, inset: measure.inset}));
    target?.focus({preventScroll: true});
    if (arrowsMove === 'selection') onSelect(next);
  };
  const windowStyle: WindowStyle = {
    height: Math.max(0, rows * stride - measure.yGap),
    '--grid-top': `${firstRow * stride}px`,
  };
  const local = (index: number): number => start + index;
  return (
    <div
      ref={viewport}
      tabIndex={-1}
      className={styles.viewport}
      onScroll={event => setScrollTop(event.currentTarget.scrollTop)}
      onKeyDownCapture={navigate}
      onClickCapture={event => {
        if (textBoxHasKey(event.target)) return;
        if (onPick === undefined || !(event.target instanceof Element)) return;
        if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return;
        const option = event.target.closest<HTMLElement>(OPTION);
        const at = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(OPTION),
        ].findIndex(node => node === option);
        if (at < 0) return;
        event.preventDefault();
        event.stopPropagation();
        onPick(start + at, event.shiftKey);
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className={styles.spacer} style={windowStyle}>
        <MediaGrid
          workspace={workspace}
          arrowsMove={arrowsMove}
          label={label}
          columns={columns}
          positionOffset={start}
          setSize={count}
          selected={
            selected !== undefined && selected >= start && selected < end
              ? selected - start
              : undefined
          }
          onSelect={index => onSelect(local(index))}
          onActivate={index => onActivate(local(index))}
          onOutput={index => onOutput(local(index))}
          onMenu={(index, anchor) => onMenu(local(index), anchor)}
          className={styles.window}
        >
          {Array.from({length: Math.max(0, end - start)}, (_, index) =>
            tile(local(index)),
          )}
        </MediaGrid>
      </div>
    </div>
  );
}
