import {useLayoutEffect, useRef, type JSX, type RefObject} from 'react';
import type {ElementFrame} from '@core/canvas';
import {BOX_HANDLES, canvasPlane} from './boxFrame';
import styles from './LargeSlide.module.css';

const BOX_EDGES = ['n', 'e', 's', 'w'] as const;

/** Selection bounds in CSS coordinates with handles anchored to the frame. */
export function BoxHandles({
  host,
  frame,
  handles,
  typing,
}: {
  readonly host: RefObject<HTMLDivElement | null>;
  readonly frame: ElementFrame;
  readonly handles: boolean;
  readonly typing: boolean;
}): JSX.Element {
  const outline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ground = host.current;
    const node = outline.current;
    if (ground === null || node === null) return undefined;
    const place = (): void => {
      const plane = canvasPlane(ground);
      node.hidden = plane === undefined;
      if (plane === undefined) return;
      const {scale, origin} = plane;
      const at = frame;
      Object.assign(node.style, {
        left: `${origin.x + at.x * scale}px`,
        top: `${origin.y + at.y * scale}px`,
        width: `${at.w * scale}px`,
        height: `${at.h * scale}px`,
      });
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(ground);
    const redraw = new MutationObserver(place);
    redraw.observe(ground, {subtree: true, childList: true});
    return () => {
      resize.disconnect();
      redraw.disconnect();
    };
  }, [host, frame]);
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
