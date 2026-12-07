import {
  isHiddenWorkspace,
  onWorkspaceVisible,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';
import {
  isSlideVisible,
  slideReadingTop,
  type SlideBounds,
} from '@core/presentation';
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {flushSync} from 'react-dom';
import {gridRange} from '@renderer/ui/lists/selection/useRowRange';
import {watchUserScroll} from './userScroll';
import {resizeAnchor, type ResizeAnchor} from './slideWindowAnchor';
import {useSlideFollow} from './useSlideFollow';

const OVERSCAN_ROWS = 1;
const INITIAL_ROWS = 2;

/**
 * How many slides to draw before the grid is measured: the visible rows plus
 * the overscan, times `tracks` columns.
 */
export function firstSlideWindowSize(
  tracks: number,
  height: number,
  stride: number,
): number {
  const visible =
    height > 0 && stride > 1 ? Math.ceil(height / stride) : INITIAL_ROWS;
  return (visible + OVERSCAN_ROWS * 2) * tracks;
}

function tileBounds(
  index: number,
  geometry: {
    tracks: number;
    stride: number;
    inset: number;
    rowGap: number;
  },
): SlideBounds | null {
  if (index < 0 || geometry.stride <= 1) return null;
  const {tracks, stride, inset, rowGap} = geometry;
  const top = Math.floor(index / tracks) * stride + inset;
  return {top, bottom: top + stride - rowGap};
}

/** Windows the show grid inside its existing panel scroll surface. */
export function useSlideWindow(
  keeper: RefObject<HTMLDivElement | null>,
  {
    count,
    columns,
    fitColumns,
    tileWidth,
    width,
    gap,
    live,
    itemId,
    startAtTop = false,
  }: {
    readonly count: number;
    readonly columns: number;
    readonly fitColumns?: number | null | undefined;
    readonly tileWidth: number;
    readonly width: number;
    readonly gap: number;
    readonly live: number | null;
    readonly itemId: string | null;
    readonly startAtTop?: boolean;
  },
) {
  const [measure, setMeasure] = useState({
    height: 0,
    inset: 0,
    band: 0,
    rowGap: 0,
  });
  const [scroll, setScroll] = useState({itemId, top: 0});
  const scrollTop = startAtTop && scroll.itemId !== itemId ? 0 : scroll.top;
  const setScrollTop = useEffectEvent((top: number) => {
    setScroll(previous =>
      previous.itemId === itemId && previous.top === top
        ? previous
        : {itemId, top},
    );
  });
  const geometry = useRef<{
    itemId: string | null;
    tracks: number;
    stride: number;
    inset: number;
    anchor?: ResizeAnchor | undefined;
  } | null>(null);
  const moving = useRef(false);
  const entered = useRef<string | null | undefined>(undefined);
  const remeasure = useRef<(sync?: boolean) => void>(() => undefined);
  const measured = useRef(false);
  const read = useRef<{
    itemId: string | null;
    count: number;
  }>({itemId, count});
  useLayoutEffect(() => {
    const viewport = keeper.current?.parentElement;
    if (!viewport) return;
    const frame = workspaceFrame(viewport);
    const scroll = (): void => {
      const last = geometry.current;
      if (
        last?.anchor &&
        Math.abs(viewport.scrollTop - last.anchor.target) > 1
      ) {
        geometry.current = {...last, anchor: undefined};
      }
      setScrollTop(viewport.scrollTop);
    };
    const stop = (): void => {
      moving.current = false;
    };
    const operatorMoved = (): void => {
      if (geometry.current) {
        geometry.current = {...geometry.current, anchor: undefined};
      }
      if (moving.current) {
        stop();
        viewport.scrollTo({top: viewport.scrollTop, behavior: 'instant'});
      }
    };
    const readNow = (sync = false): void => {
      if (isHiddenWorkspace(frame)) return;
      // NOTE(0913vision): the buffered grid element changes per item; read the current one.
      const grid =
        keeper.current?.querySelector<HTMLElement>('[role="listbox"]') ?? null;
      const css = grid === null ? null : getComputedStyle(grid);
      const px = (name: string): number =>
        parseFloat(css?.getPropertyValue(name) ?? '') || 0;
      const next = {
        height: viewport.clientHeight,
        inset: px('padding-top'),
        band: px('--size-control-xs') + px('--space-6'),
        rowGap: px('row-gap'),
      };
      const update = (): void => {
        setMeasure(last =>
          last.height === next.height &&
          last.inset === next.inset &&
          last.band === next.band &&
          last.rowGap === next.rowGap
            ? last
            : next,
        );
        scroll();
      };
      if (sync) flushSync(update);
      else update();
      measured.current = true;
    };
    remeasure.current = readNow;
    // NOTE(0913vision): A grid shown again keeps its size; the first resize
    // observation checks it in the frame, before it paints, so showing the
    // grid reads no layout first.
    const shownAgain = measured.current;
    let first = shownAgain;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            readNow(first);
            first = false;
          });
    observer?.observe(viewport);
    viewport.addEventListener('scroll', scroll, {passive: true});
    viewport.addEventListener('scrollend', stop);
    const stopWatching = watchUserScroll(viewport, operatorMoved);
    if (!shownAgain || observer === undefined) readNow(false);
    return () => {
      observer?.disconnect();
      viewport.removeEventListener('scroll', scroll);
      viewport.removeEventListener('scrollend', stop);
      stopWatching();
      remeasure.current = () => undefined;
    };
  }, [keeper]);
  // NOTE(0913vision): a grid that mounts after the panel (or per item) is read once it is there.
  useLayoutEffect(() => {
    const last = read.current;
    read.current = {itemId, count};
    const viewport = keeper.current?.parentElement;
    if (
      startAtTop &&
      last.itemId !== itemId &&
      viewport &&
      viewport.scrollTop !== 0
    ) {
      viewport.scrollTo({top: 0, behavior: 'instant'});
    }
    if (measured.current && last.itemId === itemId && last.count === count) {
      return;
    }
    remeasure.current();
  }, [keeper, itemId, count, startAtTop]);
  const tracks =
    fitColumns ??
    (width > 0
      ? Math.max(1, Math.floor((width + gap) / (tileWidth + gap)))
      : columns);
  const stride = (tileWidth * 9) / 16 + measure.band + measure.rowGap;
  const rows = Math.ceil(count / tracks);
  const {start, end} = gridRange(
    {
      top: scrollTop - measure.inset,
      height: measure.height,
      row: width > 0 ? stride : 0,
    },
    count,
    {columns: tracks, initialRows: INITIAL_ROWS, overscan: OVERSCAN_ROWS},
  );
  const first = start / tracks;
  const windowSize = firstSlideWindowSize(tracks, measure.height, stride);
  useLayoutEffect(() => {
    const viewport = keeper.current?.parentElement;
    const old = geometry.current;
    if (!viewport || isHiddenWorkspace(workspaceFrame(viewport))) return;
    const next: {
      itemId: string | null;
      tracks: number;
      stride: number;
      inset: number;
      anchor?: ResizeAnchor | undefined;
    } = {
      itemId,
      tracks,
      stride,
      inset: measure.inset,
    };
    if (
      old?.itemId === itemId &&
      old.stride > 1 &&
      stride > 1 &&
      count > 0 &&
      measure.height > 0 &&
      (old.stride !== stride || old.tracks !== tracks)
    ) {
      const top = viewport.scrollTop;
      const anchor = resizeAnchor(old, next, {
        top,
        height: measure.height,
        count,
        rowGap: measure.rowGap,
      });
      const {target} = anchor;
      next.anchor = anchor;
      geometry.current = next;
      if (Math.abs(target - top) > 0.5) {
        viewport.scrollTo({top: target, behavior: 'instant'});
      }
      setScrollTop(viewport.scrollTop);
      return;
    }
    geometry.current = {
      ...next,
      ...(old?.itemId === itemId && old.anchor ? {anchor: old.anchor} : {}),
    };
  }, [keeper, itemId, tracks, stride, measure, count]);
  const tile =
    live === null ? null : tileBounds(live, {tracks, stride, ...measure});
  const scrollToLive = (
    viewport: HTMLElement,
    top: number,
    behavior: ScrollBehavior = 'smooth',
  ): void => {
    moving.current = behavior === 'smooth';
    viewport.scrollTo({top, behavior});
  };
  const enter = (behavior: ScrollBehavior): void => {
    const viewport = keeper.current?.parentElement;
    if (!viewport || tile === null || viewport.clientHeight <= 0) return;
    const relative = (tile.top + tile.bottom) / 2 - viewport.scrollTop;
    if (
      relative < viewport.clientHeight * 0.3 ||
      relative > viewport.clientHeight * 0.55
    ) {
      const top = slideReadingTop(tile, viewport.clientHeight);
      if (Math.abs(top - viewport.scrollTop) >= 1) {
        scrollToLive(viewport, top, behavior);
      }
    }
  };
  const enterWorkspace = useEffectEvent(() => enter('instant'));
  useLayoutEffect(() => {
    const frame = keeper.current ? workspaceFrame(keeper.current) : null;
    return onWorkspaceVisible(frame, () => {
      remeasure.current(true);
      enterWorkspace();
    });
  }, [keeper]);
  const enterItem = (followsMove: boolean): void => {
    const viewport = keeper.current?.parentElement;
    if (
      measure.height <= 0 ||
      !viewport ||
      isHiddenWorkspace(workspaceFrame(viewport)) ||
      entered.current === itemId
    ) {
      return;
    }
    const first = entered.current === undefined;
    entered.current = itemId;
    if (!followsMove) enter(first ? 'instant' : 'smooth');
  };
  useSlideFollow({
    keeper,
    tile,
    shownItem: itemId,
    scroll: scrollToLive,
    onCommit: enterItem,
  });
  return {
    returnToLive: (): void => {
      const viewport = keeper.current?.parentElement;
      if (!viewport || tile === null) return;
      scrollToLive(viewport, slideReadingTop(tile, viewport.clientHeight));
    },
    away:
      tile !== null &&
      measure.height > 0 &&
      !isSlideVisible(tile, {top: scrollTop, height: measure.height}),
    start,
    end,
    windowSize,
    offset: first * stride,
    height: Math.max(0, rows * stride - measure.rowGap) + measure.inset * 2,
  };
}
