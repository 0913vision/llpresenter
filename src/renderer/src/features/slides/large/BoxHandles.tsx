import {useLayoutEffect, useRef, type JSX, type RefObject} from 'react';
import type {ThemeFrame} from '@core/schema/screens/theme';
import {BOX_HANDLES, boxPlane} from './boxFrame';
import type {PictureBox} from './pictureBoxes';
import styles from './LargeSlide.module.css';

const BOX_EDGES = ['n', 'e', 's', 'w'] as const;

/** Selection bounds in CSS coordinates with handles anchored to the frame. */
export function BoxHandles({
  host,
  box,
  frame,
}: {
  readonly host: RefObject<HTMLDivElement | null>;
  readonly box: PictureBox;
  readonly frame: ThemeFrame | undefined;
}): JSX.Element {
  const outline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ground = host.current;
    const node = outline.current;
    if (ground === null || node === null) return undefined;
    const place = (): void => {
      const plane = boxPlane(ground, box, frame);
      node.hidden = plane === undefined;
      if (plane === undefined) return;
      const {scale, origin, frame: at} = plane;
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
  }, [host, box, frame]);
  return (
    <div
      ref={outline}
      className={styles.selection}
      data-slide-box-selection
      aria-hidden
    >
      {BOX_EDGES.map(edge => (
        <span key={edge} className={styles.edge} data-box-edge={edge} />
      ))}
      {BOX_HANDLES.map(handle => (
        <span key={handle} className={styles.handle} data-box-handle={handle} />
      ))}
    </div>
  );
}
