import {useLayoutEffect, useRef, type JSX, type RefObject} from 'react';
import type {ElementFrame} from '@core/canvas';
import {Icon} from '@renderer/ui/Icon';
import {canvasPlane} from './boxFrame';
import {fitSignPosition} from './fitSignPosition';
import {Tooltip} from '@renderer/ui/popups/Tooltip';
import {fitMessage} from './textFit';
import styles from './LargeSlide.module.css';

export function FitSign({
  host,
  frame,
  size,
}: {
  readonly host: RefObject<HTMLDivElement | null>;
  readonly frame: ElementFrame;
  readonly size: number;
}): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const ground = host.current;
    const node = ref.current;
    if (ground === null || node === null) return undefined;
    const place = (): void => {
      const plane = canvasPlane(ground);
      node.hidden = plane === undefined;
      if (plane === undefined) return;
      const {width, height} = node.getBoundingClientRect();
      const {x, y} = fitSignPosition(
        {
          x: plane.origin.x + frame.x * plane.scale,
          y: plane.origin.y + (frame.y + frame.h) * plane.scale,
        },
        ground.getBoundingClientRect(),
        {
          width,
          height,
          gap: parseFloat(getComputedStyle(node).getPropertyValue('--space-8')),
        },
      );
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
    };
    place();
    const nextFrame = requestAnimationFrame(place);
    const resize = new ResizeObserver(place);
    resize.observe(ground);
    resize.observe(node);
    const redraw = new MutationObserver(records => {
      if (records.some(record => record.target !== node)) place();
    });
    redraw.observe(ground, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style', 'hidden'],
    });
    return () => {
      cancelAnimationFrame(nextFrame);
      resize.disconnect();
      redraw.disconnect();
    };
  }, [host, frame]);
  const label = fitMessage(size);
  return (
    <Tooltip text={label}>
      <span
        ref={ref}
        className={styles.fitSign}
        role="img"
        aria-label={label}
        data-fit-sign
        onPointerDown={event => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <Icon name="fit" size={16} />
        {size}
      </span>
    </Tooltip>
  );
}
