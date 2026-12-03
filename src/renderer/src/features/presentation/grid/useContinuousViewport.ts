import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {flushSync} from 'react-dom';
import {watchUserScroll} from './userScroll';

/** How long following the live slide waits after the operator scrolls. */
const PAUSE_MS = 1500;
const SMOOTH_ITEM_VIEWPORTS = 1.5;

/**
 * The sizes of the continuous view, in pixels, that its rows are laid out with.
 */
export interface ContinuousMetrics {
  readonly height: number;
  readonly top: number;
  /** The caption band under each tile. */
  readonly band: number;
  readonly rowGap: number;
}

/**
 * The scroll and sizes of the service-wide slide grid around `keeper`, and
 * when following the live slide waits: while the operator scrolls or drags
 * the view, and a while after. A scroll that keeps `windowKey` the same draws
 * nothing again.
 */
export function useContinuousViewport(
  keeper: RefObject<HTMLDivElement | null>,
  windowKey: RefObject<((top: number, height: number) => string) | undefined>,
  /** The operator moved the view by hand. */
  onOperatorScroll: () => void,
) {
  const [metrics, setMetrics] = useState<ContinuousMetrics>({
    height: 0,
    top: 0,
    band: 0,
    rowGap: 0,
  });
  const metricsRef = useRef(metrics);
  const pausedUntil = useRef(0);
  const dragging = useRef(false);
  const keyedAt = useRef(0);
  const updateTop = useCallback(
    (top: number): void => {
      const old = metricsRef.current;
      const key = windowKey.current;
      if (
        top === old.top ||
        (key !== undefined && key(old.top, old.height) === key(top, old.height))
      ) {
        return;
      }
      const next = {...old, top};
      metricsRef.current = next;
      setMetrics(next);
    },
    [windowKey],
  );
  useLayoutEffect(() => {
    const viewport = keeper.current?.parentElement;
    const grid = keeper.current?.querySelector<HTMLElement>(
      '[data-continuous-measure]',
    );
    if (!viewport || !grid) return;
    const read = (): void => {
      const css = getComputedStyle(grid);
      const px = (name: string): number =>
        parseFloat(css.getPropertyValue(name)) || 0;
      const next = {
        height: viewport.clientHeight,
        top: viewport.scrollTop,
        band: px('--size-thumb-band'),
        rowGap: px('row-gap'),
      };
      const old = metricsRef.current;
      if (
        old.height === next.height &&
        old.top === next.top &&
        old.band === next.band &&
        old.rowGap === next.rowGap
      ) {
        return;
      }
      metricsRef.current = next;
      setMetrics(next);
    };
    const scroll = (): void => updateTop(viewport.scrollTop);
    // NOTE(0913vision): Where the user scrolls, the grid stays; it follows
    // the live slide again only when the live slide changes. A scroll after a
    // key press wins over that key too, so a wheel turned right after → isn't
    // undone when the slide it put out arrives (church check B3, Nov 28).
    const defer = (): void => {
      pausedUntil.current = Date.now() + PAUSE_MS;
      keyedAt.current = 0;
      // NOTE(0913vision): A smooth scroll the grid started (to the live slide,
      // to a picked item) runs on through a wheel turn; stopping it where it
      // is lets the operator's scroll take over (church check B3, Nov 28).
      viewport.scrollTo({top: viewport.scrollTop, behavior: 'instant'});
      onOperatorScroll();
    };
    // NOTE(0913vision): A resize renders in its own frame, before it paints.
    const observer = new ResizeObserver(() => flushSync(read));
    observer.observe(viewport);
    observer.observe(grid);
    viewport.addEventListener('scroll', scroll, {passive: true});
    const stopWatching = watchUserScroll(viewport, {
      moved: defer,
      dragging: on => {
        dragging.current = on;
      },
    });
    // NOTE(0913vision): Only a key press counts as keyboard navigation; any
    // pointer press after it (a Shift+click, say) is a click again.
    const key = (event: KeyboardEvent): void => {
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
        keyedAt.current = Date.now();
      }
    };
    const pointer = (): void => {
      keyedAt.current = 0;
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', pointer, true);
    read();
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', scroll);
      stopWatching();
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointerdown', pointer, true);
    };
  }, [keeper, updateTop, onOperatorScroll]);
  const control = useMemo(
    () => ({
      /** A drag of the view is on. */
      dragging: (): boolean => dragging.current,
      /** The operator scrolled a moment ago, so following waits. */
      paused: (): boolean => Date.now() < pausedUntil.current,
      /** Scrolls to a picked item and suspends live follow during the move. */
      toItem: (viewport: HTMLElement, top: number): void => {
        pausedUntil.current = Date.now() + PAUSE_MS;
        const far =
          Math.abs(top - viewport.scrollTop) >
          viewport.clientHeight * SMOOTH_ITEM_VIEWPORTS;
        viewport.scrollTo({top, behavior: far ? 'instant' : 'smooth'});
        // NOTE(0913vision): Mount the destination before a long jump paints.
        if (far) flushSync(() => updateTop(viewport.scrollTop));
      },
      /** Lets following go on at once. */
      resume: (): void => {
        pausedUntil.current = 0;
      },
      /** A key, not the pointer, moved last, within `ms`. */
      keyedWithin: (ms: number): boolean => Date.now() - keyedAt.current < ms,
    }),
    [updateTop],
  );
  return {metrics, control};
}
