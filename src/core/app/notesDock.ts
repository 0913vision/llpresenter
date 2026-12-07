import type {NotesPoint, NotesZone} from '@core/schema/app/slideNotes';

const DRAG_THRESHOLD = 6;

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

/** Whether the cursor has moved a drag-sized distance beyond the sidebar. */
export function pastNotesZone(zone: NotesZone, point: NotesPoint): boolean {
  return isNotesDrag(
    {
      x: Math.max(zone.x, Math.min(point.x, zone.x + zone.width)),
      y: Math.max(zone.y, Math.min(point.y, zone.y + zone.height)),
    },
    point,
  );
}
