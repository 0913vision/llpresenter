import {useEffect, useRef, type PointerEvent as ReactPointerEvent} from 'react';
import {isNotesDrag} from '@core/app';
import type {NotesDrag, NotesPoint} from '@core/schema/app/slideNotes';

interface TitleDragOptions {
  readonly update: (drag: NotesDrag) => void;
  readonly onThreshold?: () => void;
  readonly tearOff?: (offset: NotesPoint) => void;
}

function screenPoint(
  event: Pick<PointerEvent, 'screenX' | 'screenY'>,
): NotesPoint {
  return {x: Math.round(event.screenX), y: Math.round(event.screenY)};
}

/** Captures the title gesture without taking over child controls. */
export function useNotesTitleDrag({
  update,
  tearOff,
  onThreshold,
}: TitleDragOptions) {
  const active = useRef<(() => void) | null>(null);
  useEffect(() => () => active.current?.(), []);
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (
        event.button !== 0 ||
        active.current !== null ||
        (event.target instanceof Element &&
          event.target.closest('button') !== null)
      ) {
        return;
      }
      const {pointerId, currentTarget: title} = event;
      const start = screenPoint(event);
      const bounds = title.getBoundingClientRect();
      const offset = {
        x: Math.round(event.clientX - bounds.x),
        y: Math.round(event.clientY - bounds.y),
      };
      let capture: HTMLElement = title;
      let lastPoint = start;
      let started = tearOff === undefined;
      const listeners = new AbortController();
      const options = {capture: true, signal: listeners.signal};
      const finish = (phase: 'drop' | 'cancel', point: NotesPoint): void => {
        active.current = null;
        listeners.abort();
        if (capture.hasPointerCapture(pointerId)) {
          capture.releasePointerCapture(pointerId);
        }
        update({phase, point});
      };
      const cancel = (): void => finish('cancel', lastPoint);
      capture.setPointerCapture(pointerId);
      active.current = cancel;
      window.addEventListener(
        'pointermove',
        move => {
          if (move.pointerId !== pointerId) return;
          lastPoint = screenPoint(move);
          if ((move.buttons & 1) === 0) {
            cancel();
            return;
          }
          if (!started) {
            if (!isNotesDrag(start, lastPoint)) return;
            started = true;
            if (tearOff !== undefined) {
              // NOTE(0913vision): The header unmounts during the handoff.
              capture = document.body;
              capture.setPointerCapture(pointerId);
              onThreshold?.();
            }
          }
          update({phase: 'move', point: lastPoint});
        },
        options,
      );
      window.addEventListener(
        'pointerup',
        up => {
          if (up.pointerId === pointerId) finish('drop', screenPoint(up));
        },
        options,
      );
      window.addEventListener(
        'pointercancel',
        lost => {
          if (lost.pointerId === pointerId) cancel();
        },
        options,
      );
      window.addEventListener(
        'lostpointercapture',
        lost => {
          if (
            lost.pointerId === pointerId &&
            !capture.hasPointerCapture(pointerId)
          ) {
            cancel();
          }
        },
        options,
      );
      window.addEventListener('blur', cancel, {signal: listeners.signal});
      window.addEventListener(
        'keydown',
        key => {
          if (key.key !== 'Escape' || !started) return;
          key.preventDefault();
          key.stopImmediatePropagation();
          cancel();
        },
        options,
      );
      tearOff?.(offset);
      update({phase: 'start', point: start});
    },
  };
}

/** Keeps the original control window in charge of an undocking gesture. */
export function useDockedNotesTitleDrag(onThreshold: () => void) {
  return useNotesTitleDrag({
    onThreshold,
    tearOff: offset => window.llp?.window.beginSlideNotesTearOff(offset),
    update: drag => window.llp?.window.dragSlideNotes(drag),
  });
}

/** Runs a handoff after the receiving surface has had a chance to paint. */
export function afterNotesPaint(handoff: () => void): () => void {
  let secondFrame: number | undefined;
  const firstFrame = requestAnimationFrame(() => {
    secondFrame = requestAnimationFrame(handoff);
  });
  return () => {
    cancelAnimationFrame(firstFrame);
    if (secondFrame !== undefined) cancelAnimationFrame(secondFrame);
  };
}
