import {useRef, useState, type PointerEvent, type RefObject} from 'react';
import {guideFrame, type ElementFrame} from '@core/canvas';
import type {CanvasGrid} from '@core/schema/app/canvasGrid';
import {tokenPixels} from '@renderer/ui/tokenPixels';
import {canvasPlane, type BoxHandle} from './boxFrame';
import {
  SLIDE_CANVAS_FRAME,
  type SlideObject,
  type SlideObjectMove,
} from './slideObjects';

interface BoxGesture {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly handle: BoxHandle | 'move';
  readonly scale: number;
  readonly object: SlideObject;
  readonly targets: readonly ElementFrame[];
  readonly distance: number;
  delta: {x: number; y: number};
}

const DRAG_THRESHOLD = 3;

function dragDelta(event: PointerEvent<HTMLDivElement>, gesture: BoxGesture) {
  return {x: event.clientX - gesture.x, y: event.clientY - gesture.y};
}

function gestureFrame(gesture: BoxGesture, grid: CanvasGrid, bypass: boolean) {
  const {object, delta, scale, handle, targets, distance} = gesture;
  if (Math.hypot(delta.x, delta.y) < DRAG_THRESHOLD) return undefined;
  return guideFrame({
    start: object.frame,
    delta: {x: Math.round(delta.x / scale), y: Math.round(delta.y / scale)},
    handle,
    keepRatio: false,
    grid: grid.snap
      ? {width: SLIDE_CANVAS_FRAME.w, spacingPercent: grid.spacingPercent}
      : undefined,
    bypass,
    scale,
    distance,
    targets,
    minimumSize: Math.min(1, object.frame.w, object.frame.h),
  });
}

/** Previews a snapped object move and saves it only on pointer release. */
export function useBoxGesture(
  host: RefObject<HTMLDivElement | null>,
  grid: CanvasGrid,
  commit: (change: SlideObjectMove) => void,
) {
  const press = useRef<BoxGesture | null>(null);
  const [draft, setDraft] = useState<
    | (SlideObjectMove &
        Pick<NonNullable<ReturnType<typeof gestureFrame>>, 'guides'>)
    | null
  >(null);

  function cancel(): boolean {
    if (press.current === null) return false;
    press.current = null;
    setDraft(null);
    return true;
  }

  function preview(gesture: BoxGesture, bypass: boolean): boolean {
    const next = gestureFrame(gesture, grid, bypass);
    setDraft(next === undefined ? null : {object: gesture.object, ...next});
    return next !== undefined;
  }

  return {
    draft,
    cancel,
    updateBypass(bypass: boolean): boolean {
      const gesture = press.current;
      if (gesture === null) return false;
      preview(gesture, bypass);
      return true;
    },
    start(
      event: PointerEvent<HTMLDivElement>,
      {
        object,
        handle = 'move',
        objects,
      }: {
        readonly object: SlideObject;
        readonly handle?: BoxGesture['handle'] | undefined;
        readonly objects: ReadonlyMap<string, SlideObject>;
      },
    ): void {
      const ground = host.current;
      if (ground === null || !event.isPrimary || event.button !== 0) return;
      const plane = canvasPlane(ground);
      if (plane === undefined) return;
      press.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        scale: plane.scale,
        object,
        handle,
        targets: [
          SLIDE_CANVAS_FRAME,
          ...[...objects.values()]
            .filter(value => value.id !== object.id)
            .map(value => value.frame),
        ],
        distance: tokenPixels(getComputedStyle(ground), '--size-guide-snap', 6),
        delta: {x: 0, y: 0},
      };
    },
    move: (event: PointerEvent<HTMLDivElement>): void => {
      const gesture = press.current;
      if (gesture?.pointerId !== event.pointerId) return;
      if ((event.buttons & 1) === 0) {
        cancel();
        return;
      }
      gesture.delta = dragDelta(event, gesture);
      if (
        preview(gesture, event.altKey) &&
        !event.currentTarget.hasPointerCapture(event.pointerId)
      ) {
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    },
    end: (event: PointerEvent<HTMLDivElement>): void => {
      const gesture = press.current;
      if (gesture?.pointerId !== event.pointerId) return;
      gesture.delta = dragDelta(event, gesture);
      const moved = gestureFrame(gesture, grid, event.altKey);
      cancel();
      if (moved === undefined) return;
      const {frame: before} = gesture.object;
      const {frame} = moved;
      if (
        frame.x !== before.x ||
        frame.y !== before.y ||
        frame.w !== before.w ||
        frame.h !== before.h
      ) {
        commit({object: gesture.object, frame});
      }
    },
  };
}
