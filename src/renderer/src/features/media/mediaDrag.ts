import {parseMediaId, type MediaId} from '@core/schema/common/ids';

/** Native drag format shared by media tiles and the slides that take a dropped media file. */
export const MEDIA_DRAG_MIME = 'application/x-llp-media';

/** The part of a `DataTransfer` that a media drag uses. */
export type MediaDragData = Pick<
  DataTransfer,
  'types' | 'getData' | 'setData' | 'effectAllowed'
>;

/** Puts a media file on a drag, so a slide can take it as an 오버레이. */
export function writeMediaDrag(
  transfer: MediaDragData,
  id: MediaId,
  chosen: readonly MediaId[] = [],
): void {
  if (chosen.length > 1) {
    transfer.setData(`${MEDIA_DRAG_MIME}-selection`, JSON.stringify(chosen));
  }
  transfer.setData(MEDIA_DRAG_MIME, id);
  transfer.effectAllowed = 'copy';
}

/** Whether a drag carries a media file; readable before the drop. */
export function hasMediaDrag(transfer: MediaDragData): boolean {
  return transfer.types.includes(MEDIA_DRAG_MIME);
}

/** The media file a drop carries, if it carries a valid one. */
export function readMediaDrag(transfer: MediaDragData): MediaId | undefined {
  const parsed = parseMediaId(transfer.getData(MEDIA_DRAG_MIME));
  return parsed.ok ? parsed.value : undefined;
}

export function readMediaSelection(transfer: MediaDragData): MediaId[] {
  const id = readMediaDrag(transfer);
  if (!id) return [];
  const raw = transfer.getData(`${MEDIA_DRAG_MIME}-selection`);
  if (!raw) return [id];
  try {
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values)) return [];
    const ids: MediaId[] = [];
    for (const value of values) {
      const parsed = parseMediaId(value);
      if (!parsed.ok) return [];
      ids.push(parsed.value);
    }
    return ids.includes(id) ? ids : [];
  } catch {
    return [];
  }
}
