import {useLayoutEffect, useRef, type JSX} from 'react';
import type {ElementFrame} from '@core/canvas';
import {BOX_HANDLES, canvasPlane} from './boxFrame';
import styles from './LargeSlide.module.css';

const BOX_EDGES = ['n', 'e', 's', 'w'] as const;

/** Selection bounds in CSS coordinates with handles anchored to the frame. */
export function BoxHandles({
  frame,
  handles,
  typing,
}: {
  readonly frame: ElementFrame;
  readonly handles: boolean;
  readonly typing: boolean;
}): JSX.Element | null {
  const outline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = outline.current;
    if (node === null) return undefined;
    // NOTE(0913vision): The parent's React ref may still be unset on mount.
    const ground = node.parentElement;
    if (ground === null) return undefined;
    const place = (): void => {
      const plane = canvasPlane(ground);
      if (node.hidden !== (plane === undefined)) {
        node.hidden = plane === undefined;
      }
      if (plane === undefined) return;
      const {scale, origin} = plane;
      Object.assign(node.style, {
        left: `${origin.x + frame.x * scale}px`,
        top: `${origin.y + frame.y * scale}px`,
        width: `${frame.w * scale}px`,
        height: `${frame.h * scale}px`,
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
  }, [frame]);
  if (frame.w <= 0 || frame.h <= 0) return null;
  return (
    <div
      ref={outline}
      className={styles.selection}
      data-typing={typing || undefined}
      data-slide-box-selection
      aria-hidden
    >
      {(handles ? BOX_EDGES : []).map(edge => (
        <span key={edge} className={styles.edge} data-box-edge={edge} />
      ))}
      {(handles ? BOX_HANDLES : []).map(handle => (
        <span key={handle} className={styles.handle} data-box-handle={handle} />
      ))}
    </div>
  );
}
