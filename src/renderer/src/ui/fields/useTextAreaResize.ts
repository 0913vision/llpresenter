import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import {
  clampTextAreaHeight,
  TEXT_AREA_HEIGHT,
} from '@core/common/textAreaHeight';
import {scrollParent} from '../lists/measure/scrollParent';

const KEYBOARD_STEP = 16;

/** A controlled vertical size, in CSS pixels. */
export interface TextAreaResize {
  readonly height: number | undefined;
  readonly label: string;
  readonly onChange: (height: number) => void;
}

export function useTextAreaResize(
  box: RefObject<HTMLTextAreaElement | null>,
  resize: TextAreaResize | undefined,
) {
  const enabled = resize !== undefined;
  const [viewportHeight, setViewportHeight] = useState<number>(
    TEXT_AREA_HEIGHT.max,
  );
  const [draft, setDraft] = useState<number>();
  const drag = useRef<{pointerId: number; y: number; height: number} | null>(
    null,
  );

  useLayoutEffect(() => {
    if (!enabled) return undefined;
    const viewport = scrollParent(box.current) ?? document.documentElement;
    const measure = () => setViewportHeight(viewport.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [box, enabled]);

  if (resize === undefined) return undefined;
  const clamp = (height: number) => clampTextAreaHeight(height, viewportHeight);
  const restingHeight = () =>
    clamp(
      resize.height ??
        box.current?.getBoundingClientRect().height ??
        TEXT_AREA_HEIGHT.min,
    );
  const change = (height: number, previous: number) => {
    if (height !== previous) resize.onChange(height);
  };
  const reset = () => resize.onChange(TEXT_AREA_HEIGHT.min);
  const abandon = () => {
    drag.current = null;
    setDraft(undefined);
  };

  const cancelDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointerId === event.pointerId) abandon();
  };

  const height = draft ?? resize.height;
  return {
    height: height === undefined ? undefined : clamp(height),
    maxHeight: clamp(TEXT_AREA_HEIGHT.max),
    grip: {
      'aria-label': resize.label,
      onDoubleClick: reset,
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? KEYBOARD_STEP : -KEYBOARD_STEP;
        const height = restingHeight();
        change(clamp(height + step), height);
      },
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        if (event.button !== 0 || drag.current !== null) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointerId: event.pointerId,
          y: event.clientY,
          height: restingHeight(),
        };
      },
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        setDraft(clamp(start.height + event.clientY - start.y));
      },
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        abandon();
        change(clamp(start.height + event.clientY - start.y), start.height);
      },
      onPointerCancel: cancelDrag,
      onLostPointerCapture: cancelDrag,
    },
  };
}
