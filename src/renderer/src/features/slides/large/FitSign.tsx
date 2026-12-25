import {useEffect, useRef, type JSX, type RefObject} from 'react';
import type {ElementFrame} from '@core/canvas';
import {Icon} from '@renderer/ui/Icon';
import {canvasPlane} from './boxFrame';
import {parseFitSignDraft} from './fitDraft';
import styles from './LargeSlide.module.css';

export const fitSignDraft = parseFitSignDraft(
  localStorage.getItem('llpFitSignDraft'),
);

export function FitSign({
  host,
  frame,
  size,
  selected,
}: {
  readonly host: RefObject<HTMLDivElement | null>;
  readonly frame: ElementFrame;
  readonly size: number;
  readonly selected: boolean;
}): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const ground = host.current;
    const node = ref.current;
    if (ground === null || node === null) return undefined;
    const place = (): void => {
      const plane = canvasPlane(ground);
      node.hidden = plane === undefined;
      if (plane === undefined) return;
      node.style.left = `${plane.origin.x + frame.x * plane.scale}px`;
      node.style.top = `${plane.origin.y + (frame.y + frame.h) * plane.scale}px`;
    };
    place();
    const nextFrame = requestAnimationFrame(place);
    const resize = new ResizeObserver(place);
    resize.observe(ground);
    const redraw = new MutationObserver(place);
    redraw.observe(ground, {subtree: true, childList: true});
    return () => {
      cancelAnimationFrame(nextFrame);
      resize.disconnect();
      redraw.disconnect();
    };
  }, [host, frame]);
  const label = `글이 다 들어가지 않아 크기를 ${size}로 줄였습니다.`;
  return (
    <button
      ref={ref}
      className={styles.fitSign}
      data-fit-sign
      data-dimmed={!selected || undefined}
      aria-label={label}
      title={label}
      type="button"
    >
      <Icon name="fit" size={16} />
      {fitSignDraft === 'b' ? size : null}
    </button>
  );
}
