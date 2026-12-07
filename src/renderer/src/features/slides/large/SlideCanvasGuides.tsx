import {useLayoutEffect, useRef, type JSX} from 'react';
import {THEME_CANVAS} from '@core/schema/screens/screens';
import type {GuideLines} from '@core/canvas';
import {CanvasGridLines, CanvasGuides} from '@renderer/ui/canvas/CanvasGuides';
import {canvasPlane} from './boxFrame';
import styles from './LargeSlide.module.css';

/** Keeps editor overlays on the actual picture inside the preview. */
export function SlideCanvasGuides({
  spacingPercent,
  guides,
}: {
  readonly spacingPercent: number | undefined;
  readonly guides: GuideLines | undefined;
}): JSX.Element {
  const overlay = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = overlay.current;
    if (node === null) return undefined;
    const ground = node.parentElement;
    if (ground === null) return undefined;
    const place = (): void => {
      const plane = canvasPlane(ground);
      if (node.hidden !== (plane === undefined)) {
        node.hidden = plane === undefined;
      }
      if (plane === undefined) return;
      const {origin, scale} = plane;
      Object.assign(node.style, {
        left: `${origin.x}px`,
        top: `${origin.y}px`,
        width: `${scale * THEME_CANVAS.width}px`,
        height: `${scale * THEME_CANVAS.height}px`,
      });
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(ground);
    const redraw = new MutationObserver(place);
    redraw.observe(ground, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    return () => {
      resize.disconnect();
      redraw.disconnect();
    };
  }, []);
  return (
    <div ref={overlay} className={styles.guides} aria-hidden="true">
      {spacingPercent === undefined ? null : (
        <CanvasGridLines spacingPercent={spacingPercent} {...THEME_CANVAS} />
      )}
      {guides === undefined ? null : (
        <CanvasGuides guides={guides} {...THEME_CANVAS} />
      )}
    </div>
  );
}
