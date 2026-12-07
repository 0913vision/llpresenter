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
 * Measures the grid and lets the operator interrupt any smooth scroll.
 * A scroll that keeps `windowKey` the same draws nothing again.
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
  const moving = useRef(false);
  const [bringingLive, setBringingLive] = useState(false);
  const updateTop = useCallback(
    (top: number): void => {
      const old = metricsRef.current;
      const key = windowKey.current;
      if (top === old.top) return;
      const next = {...old, top};
      metricsRef.current = next;
      if (
        key === undefined ||
        key(old.top, old.height) !== key(top, old.height)
      ) {
        setMetrics(next);
      }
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
    const stop = (): void => {
      moving.current = false;
      setBringingLive(false);
    };
    const operatorMoved = (): void => {
      if (moving.current) {
        stop();
        viewport.scrollTo({top: viewport.scrollTop, behavior: 'instant'});
      }
      onOperatorScroll();
    };
    // NOTE(0913vision): A resize renders in its own frame, before it paints.
    const observer = new ResizeObserver(() => flushSync(read));
    observer.observe(viewport);
    observer.observe(grid);
    viewport.addEventListener('scroll', scroll, {passive: true});
    viewport.addEventListener('scrollend', stop);
    const stopWatching = watchUserScroll(viewport, operatorMoved);
    read();
    return () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', scroll);
      viewport.removeEventListener('scrollend', stop);
      stopWatching();
    };
  }, [keeper, updateTop, onOperatorScroll]);
  const control = useMemo(
    () => ({
      /** Scrolls to a picked item. */
      toItem: (viewport: HTMLElement, top: number): void => {
        const far =
          Math.abs(top - viewport.scrollTop) >
          viewport.clientHeight * SMOOTH_ITEM_VIEWPORTS;
        moving.current = !far && top !== viewport.scrollTop;
        setBringingLive(false);
        viewport.scrollTo({top, behavior: far ? 'instant' : 'smooth'});
        // NOTE(0913vision): Mount the destination before a long jump paints.
        if (far) flushSync(() => updateTop(viewport.scrollTop));
      },
      toLive: (viewport: HTMLElement, top: number): void => {
        moving.current = true;
        setBringingLive(true);
        viewport.scrollTo({top, behavior: 'smooth'});
      },
      position: (viewport: HTMLElement, top: number): void => {
        moving.current = false;
        setBringingLive(false);
        viewport.scrollTo({top, behavior: 'instant'});
        updateTop(viewport.scrollTop);
      },
    }),
    [updateTop],
  );
  return {metrics, control, bringingLive};
}
