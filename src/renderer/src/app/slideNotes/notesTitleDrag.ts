import {useRef, type PointerEvent} from 'react';
import type {NotesDrag, NotesPoint} from '@core/schema/app/slideNotes';

interface TitleDrag {
  readonly id: number;
  readonly start: NotesPoint;
}

function screenPoint(event: PointerEvent<HTMLElement>): NotesPoint {
  return {x: Math.round(event.screenX), y: Math.round(event.screenY)};
}

/** Captures the title gesture without taking over child controls. */
export function useNotesTitleDrag(
  handle: (
    drag: NotesDrag,
    start: NotesPoint,
    event: PointerEvent<HTMLDivElement>,
  ) => void,
) {
  const pointer = useRef<TitleDrag | null>(null);
  return {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || pointer.current !== null) return;
      const start = screenPoint(event);
      event.currentTarget.setPointerCapture(event.pointerId);
      pointer.current = {id: event.pointerId, start};
      handle({phase: 'start', point: start}, start, event);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const drag = pointer.current;
      if (drag?.id === event.pointerId) {
        handle({phase: 'move', point: screenPoint(event)}, drag.start, event);
      }
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const drag = pointer.current;
      if (drag?.id !== event.pointerId) return;
      pointer.current = null;
      handle({phase: 'drop', point: screenPoint(event)}, drag.start, event);
    },
    onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => {
      const drag = pointer.current;
      if (drag?.id !== event.pointerId) return;
      pointer.current = null;
      handle({phase: 'cancel', point: screenPoint(event)}, drag.start, event);
    },
  };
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
