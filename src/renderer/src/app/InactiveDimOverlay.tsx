import {useLayoutEffect, useState, type JSX} from 'react';
import styles from './InactiveDimOverlay.module.css';

interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Geometry {
  readonly top: number;
  readonly holes: readonly Rectangle[];
}

const EXEMPT =
  '[data-preview-picture], [data-workspace="show"] [role="option"][data-state~="live"], [data-inactive-indicator], [data-tone="live"], [data-tone="ok"]';

/** Keeps the screen previews and live slide clear inside the dimming overlay. */
export function InactiveDimOverlay({
  visible,
}: {
  readonly visible: boolean;
}): JSX.Element | null {
  const [geometry, setGeometry] = useState<Geometry>({top: 0, holes: []});
  useLayoutEffect(() => {
    const root = document.querySelector('[data-inactive-draft="y"]');
    if (root === null) return;
    const liveRing = Number.parseFloat(
      getComputedStyle(root).getPropertyValue('--size-live-bar'),
    );
    let frame = 0;
    const watched = new WeakSet<Element>();
    const observer = new ResizeObserver(schedule);
    function watch(element: Element): void {
      if (!watched.has(element)) {
        watched.add(element);
        observer.observe(element);
      }
    }
    function measure(): void {
      frame = 0;
      const menu = root?.querySelector('[data-workspace-toolbar]');
      const elements = Array.from(root?.querySelectorAll(EXEMPT) ?? []);
      for (const element of elements) watch(element);
      const holes = elements.map(element => {
        const rect = element.getBoundingClientRect();
        const inset = element.matches('[data-state~="live"]') ? liveRing : 0;
        return {
          x: rect.x - inset,
          y: rect.y - inset,
          width: rect.width + inset * 2,
          height: rect.height + inset * 2,
        };
      });
      const next = {top: menu?.getBoundingClientRect().bottom ?? 0, holes};
      setGeometry(current =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    }
    function schedule(): void {
      if (frame === 0) frame = requestAnimationFrame(measure);
    }
    watch(root);
    const mutations = new MutationObserver(schedule);
    mutations.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-state'],
    });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    measure();
    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);
  if (!visible) return null;
  return (
    <svg className={styles.overlay} aria-hidden="true">
      <mask
        id="inactive-dim-holes"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="100%"
        height="100%"
      >
        <rect width="100%" height="100%" fill="white" />
        {geometry.holes.map(({x, y, width, height}, index) => (
          <rect
            key={index}
            x={x}
            y={y}
            width={width}
            height={height}
            fill="black"
          />
        ))}
      </mask>
      <rect
        x="0"
        y={geometry.top}
        width="100%"
        height="100%"
        fill="black"
        fillOpacity="0.25"
        mask="url(#inactive-dim-holes)"
      />
    </svg>
  );
}
