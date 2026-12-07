import {
  isHiddenWorkspace,
  onWorkspaceVisible,
  workspaceFrame,
} from '@renderer/ui/panels/workspaceVisibility';
import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {flushSync} from 'react-dom';

import type {ThumbnailGridMeasure} from '@core/slides';

const UNMEASURED: ThumbnailGridMeasure = {width: 0, gap: 0};

function pixelsOf(value: string): number {
  const pixels = Number.parseFloat(value);
  return Number.isFinite(pixels) ? pixels : 0;
}

function sameMeasure(
  a: ThumbnailGridMeasure,
  b: ThumbnailGridMeasure,
): boolean {
  return a.width === b.width && a.gap === b.gap;
}

/**
 * Measures the grid element that `selector` finds inside `container`, and
 * measures it again whenever its size changes. Stays unmeasured (zero) where
 * `ResizeObserver` doesn't exist. The observer is released on unmount.
 */
export function useGridMeasure(
  container: RefObject<HTMLElement | null>,
  selector: string,
  onMeasure?: (measure: ThumbnailGridMeasure) => void,
): ThumbnailGridMeasure {
  const [measure, setMeasure] = useState(UNMEASURED);
  // NOTE(0913vision): Only the observer sets the measure, so it keeps the
  // latest one here too.
  const latest = useRef(UNMEASURED);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    let grid: HTMLElement | null = null;
    let pending: ResizeObserverEntry | undefined;
    const frame = workspaceFrame(root);
    const update = (entry: ResizeObserverEntry): void => {
      if (entry.target !== grid || !grid.isConnected) return;
      const next = {
        width: entry.contentRect.width,
        gap: pixelsOf(getComputedStyle(grid).columnGap),
      };
      if (sameMeasure(latest.current, next)) return;
      latest.current = next;
      flushSync(() => setMeasure(next));
    };
    const unwatch = onWorkspaceVisible(frame, () => {
      if (pending === undefined) return;
      const entry = pending;
      pending = undefined;
      update(entry);
    });
    const observer = new ResizeObserver(entries => {
      const entry = entries.filter(each => each.target === grid).at(-1);
      // NOTE(0913vision): a grid that left the document reports zero; the next grid measures.
      if (!entry || !grid?.isConnected) return;
      if (isHiddenWorkspace(frame)) {
        pending = entry;
        return;
      }
      pending = undefined;
      update(entry);
    });
    // NOTE(0913vision): a buffered grid replaces its grid element per item; follow the current one.
    const attach = (): void => {
      const found = root.querySelector<HTMLElement>(selector);
      if (found === grid) return;
      if (grid) observer.unobserve(grid);
      grid = found;
      if (grid) observer.observe(grid);
    };
    attach();
    const swaps =
      typeof MutationObserver === 'undefined'
        ? undefined
        : new MutationObserver(attach);
    swaps?.observe(root, {childList: true, subtree: true});
    return () => {
      unwatch();
      swaps?.disconnect();
      observer.disconnect();
    };
  }, [container, selector]);
  useLayoutEffect(() => onMeasure?.(measure), [measure, onMeasure]);
  return measure;
}
