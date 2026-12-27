import type {MediaItem} from '@core/schema/media/mediaList';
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

/** Native dragover exposes the types, but keeps the payload private until drop. */
export function writeVisualDrag(
  transfer: MediaDragData,
  count: number,
  grabbed: Pick<MediaItem, 'kind'> | null,
): void {
  transfer.setData(`${MEDIA_DRAG_MIME}-visual-${count}`, '');
  if (grabbed?.kind === 'audio') {
    transfer.setData(`${MEDIA_DRAG_MIME}-audio`, '');
  }
  if (!grabbed || grabbed.kind === 'audio') {
    transfer.setData(`${MEDIA_DRAG_MIME}-no-background`, '');
  }
}

/** Whether a drag carries a media file; readable before the drop. */
export function hasMediaDrag(transfer: MediaDragData): boolean {
  return transfer.types.includes(MEDIA_DRAG_MIME);
}

export function visualDragCount(transfer: MediaDragData): number {
  const prefix = `${MEDIA_DRAG_MIME}-visual-`;
  const type = transfer.types.find(value => value.startsWith(prefix));
  return type === undefined ? 1 : Number(type.slice(prefix.length));
}

export function isAudioDrag(transfer: MediaDragData): boolean {
  return transfer.types.includes(`${MEDIA_DRAG_MIME}-audio`);
}

export function canDropBackground(transfer: MediaDragData): boolean {
  return !transfer.types.includes(`${MEDIA_DRAG_MIME}-no-background`);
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
