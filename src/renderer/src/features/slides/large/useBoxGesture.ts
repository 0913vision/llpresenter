import {useRef, useState, type PointerEvent, type RefObject} from 'react';
import type {ThemeFrame} from '@core/schema/screens/theme';
import {boxPlane, moveBoxFrame, type BoxHandle} from './boxFrame';
import type {PictureBox} from './pictureBoxes';

interface BoxGesture {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly handle?: BoxHandle | undefined;
  readonly frame: ThemeFrame;
  readonly scale: number;
  readonly box: PictureBox;
}

const DRAG_THRESHOLD = 3;

function gestureFrame(
  event: PointerEvent<HTMLDivElement>,
  gesture: BoxGesture,
): ThemeFrame | undefined {
  const x = event.clientX - gesture.x;
  const y = event.clientY - gesture.y;
  if (Math.hypot(x, y) < DRAG_THRESHOLD) return undefined;
  return moveBoxFrame(
    gesture.frame,
    {x: Math.round(x / gesture.scale), y: Math.round(y / gesture.scale)},
    gesture.handle,
  );
}

/** Previews a pointer gesture and saves its frame only when it is released. */
export function useBoxGesture(
  host: RefObject<HTMLDivElement | null>,
  commit: (box: PictureBox, frame: ThemeFrame) => void,
) {
  const press = useRef<BoxGesture | null>(null);
  const [draft, setDraft] = useState<{
    readonly box: string;
    readonly frame: ThemeFrame;
  } | null>(null);

  function cancel(): boolean {
    if (press.current === null) return false;
    press.current = null;
    setDraft(null);
    return true;
  }

  return {
    draft,
    cancel,
    start(
      event: PointerEvent<HTMLDivElement>,
      {
        box,
        frame,
        handle,
      }: {
        readonly box: PictureBox;
        readonly frame: ThemeFrame | undefined;
        readonly handle: BoxHandle | undefined;
      },
    ): void {
      const ground = host.current;
      if (ground === null || !event.isPrimary || event.button !== 0) return;
      const plane = boxPlane(ground, box, frame);
      if (plane === undefined) return;
      press.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        frame: plane.frame,
        scale: plane.scale,
        box,
        handle,
      };
    },
    move: (event: PointerEvent<HTMLDivElement>): void => {
      const gesture = press.current;
      if (gesture?.pointerId !== event.pointerId) return;
      if ((event.buttons & 1) === 0) {
        cancel();
        return;
      }
      const frame = gestureFrame(event, gesture);
      if (
        frame !== undefined &&
        !event.currentTarget.hasPointerCapture(event.pointerId)
      ) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      setDraft(frame === undefined ? null : {box: gesture.box.name, frame});
    },
    end: (event: PointerEvent<HTMLDivElement>): void => {
      const gesture = press.current;
      if (gesture?.pointerId !== event.pointerId) return;
      const frame = gestureFrame(event, gesture);
      cancel();
      if (frame !== undefined) commit(gesture.box, frame);
    },
  };
}
