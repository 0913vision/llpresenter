import {
  isHiddenWorkspace,
  onWorkspaceVisible,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';
import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {
  isPanelRowId,
  type PanelRowId,
  type PanelRows,
} from '@core/schema/app/panelRows';
import type {ResizeSession} from '@renderer/ui/panels/ResizeGap';
import {fitRows} from './panelRowHeights';
import type {SizeClass} from '@core/schema/app/appConfig';
import {tokenPixels} from '../tokenPixels';

/** Where a panel keeps its row heights, per window size class. */
export interface RowSizeStore {
  loadRows?(sizeClass: SizeClass): PanelRows | undefined;
  resetNotesHeight?(sizeClass: SizeClass): void;
  saveRows?(sizeClass: SizeClass, rows: PanelRows): void;
}

interface Row {
  readonly element: HTMLElement;
  readonly id: PanelRowId | undefined;
  readonly minimum: number;
  natural: boolean;
}

function minimumHeight(row: Row): number {
  return row.natural ? row.element.getBoundingClientRect().height : row.minimum;
}

function rowPair(
  rows: readonly Row[],
  index: number,
): readonly [number, number] {
  let before = index;
  let after = index + 1;
  while (before >= 0 && rows[before]?.id === undefined) before--;
  while (after < rows.length && rows[after]?.id === undefined) after++;
  return [before, after];
}

interface DragLifetime {
  active: boolean;
  alive: boolean;
}

function beginRowDrag({
  parent,
  rows,
  index,
  lifetime,
  refit,
  save,
}: {
  readonly parent: HTMLElement;
  readonly rows: readonly Row[];
  readonly index: number;
  readonly lifetime: DragLifetime;
  readonly refit: () => void;
  readonly save: (rows: PanelRows) => void;
}): ResizeSession | undefined {
  if (!lifetime.alive || lifetime.active) return undefined;
  const [before, after] = rowPair(rows, index);
  const top = rows[before];
  const bottom = rows[after];
  if (!top || !bottom) return undefined;
  const heights = rows.map(row => row.element.getBoundingClientRect().height);
  const startTop = heights[before] ?? 0;
  const startBottom = heights[after] ?? 0;
  if (startTop + startBottom <= top.minimum + bottom.minimum) return undefined;
  lifetime.active = true;
  let movement = 0;
  let changed = false;
  return {
    move: delta => {
      if (!lifetime.alive || !lifetime.active) return;
      const next = Math.max(
        top.minimum - startTop,
        Math.min(startBottom - bottom.minimum, delta),
      );
      if (next === movement) return;
      changed = true;
      movement = next;
      for (const row of [top, bottom]) {
        if (row.id === 'show.notes') row.natural = false;
      }
      heights[before] = startTop + movement;
      heights[after] = startBottom - movement;
      writeRows(parent, rows, heights);
    },
    end: () => {
      if (!lifetime.alive || !lifetime.active) return;
      lifetime.active = false;
      if (movement === 0) {
        if (changed) refit();
        return;
      }
      const saved: Partial<Record<PanelRowId, number>> = {};
      rows.forEach((row, at) => {
        const height = heights[at];
        if (row.id !== undefined && height !== undefined && !row.natural) {
          saved[row.id] = height;
        }
      });
      save(saved);
    },
  };
}

function readRows(container: HTMLElement): Row[] {
  return Array.from(container.children).flatMap(element => {
    if (
      !(element instanceof HTMLElement) ||
      element.dataset['resizePanel'] === undefined
    ) {
      return [];
    }
    const id = element.dataset['resizePanel'];
    return [
      {
        element,
        id: isPanelRowId(id) ? id : undefined,
        natural:
          element.dataset['resizeFixed'] !== undefined ||
          element.dataset['resizeContent'] !== undefined,
        minimum: parseFloat(getComputedStyle(element).minHeight) || 0,
      },
    ];
  });
}

function writeRows(
  container: HTMLElement,
  rows: readonly Row[],
  heights: readonly number[],
): void {
  rows.forEach(({element, natural}, index) => {
    if (natural) return;
    const height = heights[index] ?? 0;
    element.style.flex = `0 0 ${height}px`;
    element.style.height = `${height}px`;
    element.style.maxHeight = 'none';
  });
  if (getComputedStyle(container).display !== 'grid') return;
  container.style.gridTemplateRows = heights
    .map((height, index) =>
      rows[index]?.natural ? 'max-content' : `${height}px`,
    )
    .join(' var(--panel-gap) ');
}

/** Resizes adjacent flexible rows, retaining fixed controls and panel minimums. */
function clearRows(parent: HTMLElement, rows: readonly Row[]): void {
  parent.style.removeProperty('grid-template-rows');
  rows.forEach(({element}) => {
    element.style.removeProperty('flex');
    element.style.removeProperty('height');
    element.style.removeProperty('max-height');
  });
}

function rowElements(parent: HTMLElement): HTMLElement[] {
  return Array.from(parent.children).filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement &&
      element.dataset['resizePanel'] !== undefined,
  );
}

/** Whether each gap can move: the rows around it are taller than their minimums. */
function movableGaps(rows: readonly Row[]): boolean[] {
  return rows.slice(0, -1).map((_, index) => {
    const [before, after] = rowPair(rows, index);
    const top = rows[before];
    const bottom = rows[after];
    return (
      top !== undefined &&
      bottom !== undefined &&
      top.element.getBoundingClientRect().height +
        bottom.element.getBoundingClientRect().height >
        top.minimum + bottom.minimum + 1
    );
  });
}

/**
 * The height each row asks for: its saved height, or its height now when
 * none is saved. Fixed rows follow their current content height.
 */
function preferredHeights(rows: readonly Row[], saved: PanelRows): number[] {
  return rows.map(row =>
    row.id === undefined || row.natural
      ? minimumHeight(row)
      : (saved[row.id] ?? row.element.getBoundingClientRect().height),
  );
}

/**
 * The height the rows share: the column's, less its gaps and padding. With
 * `preserveCollapsed`, it is at least what the 진행 workspace gives a column
 * below one panel header, so a collapsed panel keeps the rows' heights.
 */
function availableHeight(
  parent: HTMLElement,
  count: number,
  preserveCollapsed: boolean,
): number {
  const style = getComputedStyle(parent);
  const gap = tokenPixels(style, '--panel-gap');
  const workspace = preserveCollapsed
    ? parent.closest<HTMLElement>('[data-workspace-layout="show"]')
    : null;
  const collapsedHeight =
    workspace === null
      ? 0
      : workspace.clientHeight -
        tokenPixels(style, '--size-panel-header') -
        gap;
  return (
    Math.max(parent.clientHeight, collapsedHeight) -
    (count - 1) * gap -
    (parseFloat(style.paddingTop) || 0) -
    (parseFloat(style.paddingBottom) || 0)
  );
}

/** The rows' heights as they are shown, rounded, by row id. */
function shownHeights(rows: readonly Row[]): PanelRows {
  return Object.fromEntries(
    rows.flatMap(row =>
      row.id === undefined || row.id === 'show.notes'
        ? []
        : [[row.id, Math.round(row.element.getBoundingClientRect().height)]],
    ),
  );
}

interface AppliedRows {
  readonly parent: HTMLElement;
  readonly rows: readonly Row[];
  readonly deps: readonly unknown[];
}

/**
 * Lays out the rows of a panel column from the heights saved for the window's
 * size class, and resizes them by dragging the gaps between them. The `fill`
 * row takes what is left.
 */
export function useRowLayout({
  container,
  store,
  sizeClass,
  layoutKey,
  fill = 'last',
  enabled = true,
  preserveCollapsed = false,
}: {
  readonly container: RefObject<HTMLElement | null>;
  readonly store: RowSizeStore;
  readonly sizeClass: SizeClass;
  readonly layoutKey: string;
  readonly fill?: 'first' | 'last';
  readonly enabled?: boolean;
  readonly preserveCollapsed?: boolean;
}): {
  begin(index: number): ResizeSession | undefined;
  canResize(index: number): boolean;
  fitContent(index: number): void;
  reset(): void;
  resetNotes(): void;
} {
  const [movable, setMovable] = useState<readonly boolean[]>([]);
  const begin = useRef<(index: number) => ResizeSession | undefined>(
    () => undefined,
  );
  const applied = useRef<AppliedRows | null>(null);
  const resetNotes = useRef<() => void>(() => undefined);
  const fitContent = useRef<(index: number) => void>(() => undefined);
  const reset = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const parent = container.current;
    const deps = [
      parent,
      store,
      sizeClass,
      layoutKey,
      fill,
      enabled,
      preserveCollapsed,
    ];
    // NOTE(0913vision): Rows shown again (진행 stays built while another
    // workspace shows) keep their heights; the resize observer checks them in
    // the first frame, before it paints, so showing them reads no layout
    // first. Rows of another layout start again from their own sizes.
    const last = applied.current;
    const elements = parent ? rowElements(parent) : [];
    const shownAgain =
      last !== null &&
      last.deps.every((value, index) => value === deps[index]) &&
      last.rows.length === elements.length &&
      last.rows.every((row, index) => row.element === elements[index]);
    if (last !== null && !shownAgain) {
      clearRows(last.parent, last.rows);
      applied.current = null;
    }
    if (!parent || !enabled) return undefined;
    const rows = shownAgain ? last.rows : readRows(parent);
    if (rows.length < 2) return undefined;
    applied.current = {parent, rows, deps};
    const lifetime: DragLifetime = {active: false, alive: true};
    const frame = workspaceFrame(parent);
    const updateMovable = (): void => {
      const next = movableGaps(rows);
      setMovable(previous =>
        previous.length === next.length &&
        previous.every((value, index) => value === next[index])
          ? previous
          : next,
      );
    };
    const refit = (): void => {
      if (!lifetime.alive || lifetime.active || isHiddenWorkspace(frame)) {
        return;
      }
      const saved = store.loadRows?.(sizeClass);
      const notes = rows.find(row => row.id === 'show.notes');
      const height = saved?.['show.notes'];
      if (height === undefined) parent.style.removeProperty('--notes-height');
      else parent.style.setProperty('--notes-height', `${height}px`);
      if (notes) {
        notes.natural =
          height === undefined ||
          notes.element.querySelector('[aria-expanded="false"]') !== null;
        if (notes.natural) {
          notes.element.style.removeProperty('height');
          notes.element.style.removeProperty('flex');
          notes.element.style.removeProperty('max-height');
        }
      }
      if (
        !saved ||
        !rows.some(row => row.id !== undefined && saved[row.id] !== undefined)
      ) {
        updateMovable();
        return;
      }
      writeRows(
        parent,
        rows,
        fitRows({
          preferred: preferredHeights(rows, saved),
          minimums: rows.map(minimumHeight),
          available: availableHeight(parent, rows.length, preserveCollapsed),
          fill: fill === 'first' ? 0 : rows.length - 1,
        }),
      );
      updateMovable();
    };
    const observer =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(refit)
        : undefined;
    if (!shownAgain || observer === undefined) refit();
    observer?.observe(parent);
    for (const row of rows) {
      if (row.natural || row.id === 'show.notes') {
        observer?.observe(row.element);
      }
    }
    window.addEventListener('resize', refit);
    const unwatch = onWorkspaceVisible(frame, refit);
    begin.current = index =>
      beginRowDrag({
        parent,
        rows,
        index,
        lifetime,
        refit,
        save: saved => {
          store.saveRows?.(sizeClass, saved);
          refit();
        },
      });
    resetNotes.current = () => {
      store.resetNotesHeight?.(sizeClass);
      clearRows(parent, rows);
      refit();
    };
    fitContent.current = index => {
      const row = rows[index];
      if (!row || lifetime.active) return;
      const preferred = rows.map(
        ({element}) => element.getBoundingClientRect().height,
      );
      preferred[index] = Array.from(row.element.children).reduce(
        (sum, child) => {
          const content = child.firstElementChild;
          return (
            sum +
            (content && getComputedStyle(child).overflowY === 'auto'
              ? content.getBoundingClientRect().height
              : child.getBoundingClientRect().height)
          );
        },
        0,
      );
      const heights = fitRows({
        preferred,
        minimums: rows.map(minimumHeight),
        available: availableHeight(parent, rows.length, preserveCollapsed),
        fill: index === 0 ? 1 : 0,
      });
      writeRows(parent, rows, heights);
      store.saveRows?.(sizeClass, shownHeights(rows));
      updateMovable();
    };
    reset.current = () => {
      clearRows(parent, rows);
      store.saveRows?.(sizeClass, shownHeights(rows));
      refit();
    };
    return () => {
      lifetime.alive = false;
      begin.current = () => undefined;
      resetNotes.current = () => undefined;
      fitContent.current = () => undefined;
      reset.current = () => undefined;
      observer?.disconnect();
      window.removeEventListener('resize', refit);
      unwatch();
    };
  }, [
    container,
    store,
    sizeClass,
    layoutKey,
    fill,
    enabled,
    preserveCollapsed,
  ]);
  return {
    begin: index => begin.current(index),
    canResize: index => movable[index] === true,
    fitContent: index => fitContent.current(index),
    reset: () => reset.current(),
    resetNotes: () => resetNotes.current(),
  };
}
