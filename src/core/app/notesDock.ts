import type {NotesPoint, NotesZone} from '@core/schema/app/slideNotes';

// NOTE(0913vision): Match the default Windows drag distance in pixels.
const DRAG_THRESHOLD = 4;

/** Whether the cursor has left the click target by a drag-sized distance. */
export function isNotesDrag(start: NotesPoint, end: NotesPoint): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) >= DRAG_THRESHOLD;
}

/** The target includes its top and left edges and excludes the outside edges. */
export function inNotesZone(
  zone: NotesZone | null,
  point: NotesPoint,
): boolean {
  return (
    zone !== null &&
    point.x >= zone.x &&
    point.x < zone.x + zone.width &&
    point.y >= zone.y &&
    point.y < zone.y + zone.height
  );
}
