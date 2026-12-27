import type {MediaId, ServiceItemId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import {useMedia} from '@renderer/platform/documents/media';
import {MISSING_MEDIA_TIP} from '@renderer/platform/problemReasons';
import {runEdit, type Report} from '@renderer/session/service/serviceEdit';
import {insertBefore} from '@renderer/session/service/serviceOrderEdits';
import {warningNotice} from '@renderer/ui/popups/notices';
import {mediaName} from './mediaEntries';
import {newMediaItem} from './newMediaItem';

export const AUDIO_BACKGROUND_REASON = '오디오를 배경으로 사용할 수 없습니다.';

/** Resolve the selection at the time of the command, keeping its displayed order. */
export function visualMedia(
  ids: readonly MediaId[],
  report: Report,
  {
    items,
    missing,
  }: {
    readonly items: readonly MediaItem[];
    readonly missing: ReadonlySet<MediaId> | null;
  } = useMedia.getState(),
): MediaItem[] {
  const byId = new Map(items.map(item => [item.id, item]));
  const available: MediaItem[] = [];
  const gone: string[] = [];
  let audio = false;
  for (const id of new Set(ids)) {
    const item = byId.get(id);
    if (!item || !missing || missing.has(id)) {
      gone.push(item ? mediaName(item) : id);
    } else if (item.kind === 'audio') {
      audio = true;
    } else {
      available.push(item);
    }
  }
  if (gone.length) {
    report({
      ...warningNotice('media:add-missing', MISSING_MEDIA_TIP),
      meta: gone,
    });
  }
  if (audio) report(warningNotice('media:add-audio', AUDIO_BACKGROUND_REASON));
  return available;
}

export function addMediaToOrder(
  ids: readonly MediaId[],
  before: ServiceItemId | null,
  {
    report,
    snapshot,
  }: {
    readonly report: Report;
    readonly snapshot?: Parameters<typeof visualMedia>[2];
  },
): void {
  const items = visualMedia(ids, report, snapshot).map(newMediaItem);
  if (items.length > 0) runEdit(insertBefore(items, before), report);
}
