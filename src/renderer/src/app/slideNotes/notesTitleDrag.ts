import {useEffect, useRef, type PointerEvent as ReactPointerEvent} from 'react';
import {isNotesDrag} from '@core/app';
import type {NotesDrag, NotesPoint} from '@core/schema/app/slideNotes';

interface TitleDragOptions {
  readonly update: (drag: NotesDrag) => void;
  readonly tearOff?: (offset: NotesPoint) => boolean;
}

function screenPoint(
  event: Pick<PointerEvent, 'screenX' | 'screenY'>,
): NotesPoint {
  return {x: Math.round(event.screenX), y: Math.round(event.screenY)};
}

/** Captures the title gesture without taking over child controls. */
export function useNotesTitleDrag({update, tearOff}: TitleDragOptions) {
  const active = useRef<(() => void) | null>(null);
  useEffect(() => () => active.current?.(), []);
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (
        event.button !== 0 ||
        active.current !== null ||
        Array.from(event.currentTarget.querySelectorAll('button')).some(
          button => event.nativeEvent.composedPath().includes(button),
        )
      ) {
        return;
      }
      const {pointerId, currentTarget: title} = event;
      const source = title.ownerDocument.defaultView;
      if (!source) return;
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
        if (started) update({phase, point});
      };
      const cancel = (): void => finish('cancel', lastPoint);
      capture.setPointerCapture(pointerId);
      active.current = cancel;
      source.addEventListener(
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
            if (tearOff !== undefined) {
              // NOTE(0913vision): The header unmounts during the handoff.
              capture = title.ownerDocument.body;
              capture.setPointerCapture(pointerId);
              if (!tearOff(offset)) {
                cancel();
                return;
              }
            }
            started = true;
          }
          update({phase: 'move', point: lastPoint});
        },
        options,
      );
      source.addEventListener(
        'pointerup',
        up => {
          if (up.pointerId === pointerId) finish('drop', screenPoint(up));
        },
        options,
      );
      source.addEventListener(
        'pointercancel',
        lost => {
          if (lost.pointerId === pointerId) cancel();
        },
        options,
      );
      source.addEventListener(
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
      source.addEventListener('blur', cancel, {signal: listeners.signal});
      source.addEventListener(
        'keydown',
        key => {
          if (key.key !== 'Escape' || !started) return;
          key.preventDefault();
          key.stopImmediatePropagation();
          cancel();
        },
        options,
      );
      if (started) update({phase: 'start', point: start});
    },
  };
}

/** Keeps the original control window in charge of an undocking gesture. */
export function useDockedNotesTitleDrag(open: () => boolean) {
  return useNotesTitleDrag({
    tearOff: offset => {
      const threshold = Date.now();
      if (!open()) return false;
      window.llp?.window.beginSlideNotesTearOff({offset, threshold});
      return true;
    },
    update: drag => window.llp?.window.dragSlideNotes(drag),
  });
}

/** Runs a handoff after the receiving surface has had a chance to paint. */
export function afterNotesPaint(
  handoff: () => void,
  surface: Window = window,
): () => void {
  let secondFrame: number | undefined;
  const firstFrame = surface.requestAnimationFrame(() => {
    secondFrame = surface.requestAnimationFrame(handoff);
  });
  return () => {
    surface.cancelAnimationFrame(firstFrame);
    if (secondFrame !== undefined) surface.cancelAnimationFrame(secondFrame);
  };
}
