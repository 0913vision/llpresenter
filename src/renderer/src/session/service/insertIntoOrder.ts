import {
  createServiceItemId,
  type ServiceItemId,
  type SongId,
} from '@core/schema/common/ids';
import {hasSlides, type ServiceItem} from '@core/schema/services/service';
import {quickAddBefore} from '@core/services';
import type {LlpApi} from '@contracts/ipc/api';
import {useHeaderRename} from './headerRename';
import {insertItem, insertSong} from './serviceOrderEdits';
import {openInPrep} from '../prepTarget';
import {rememberBiblePassage} from '../recentWriter';
import {runEdit, type Report} from './serviceEdit';
import type {OpenServiceResult} from './openService';
import {useShow} from '../show/showStore';
import {orderSelectionId} from '../show/orderSelection';

/** The row a new item goes in front of: after the selected one. */
export function rowAfterSelected(): ServiceItemId | null {
  const before = quickAddBefore(useShow.getState().rows, orderSelectionId());
  return before === null ? null : createServiceItemId(before);
}

/** Puts a new item in the 예배 순서, and opens the ones that start empty. */
export function insertNewItem(
  item: ServiceItem,
  before: ServiceItemId | null,
  {
    report,
    edit = false,
    announcement,
    focus = false,
  }: {
    readonly report: Report;
    readonly announcement?: string | undefined;
    /** Opens the item in 준비 to be filled in. */
    readonly edit?: boolean;
    readonly focus?: boolean;
  },
): void {
  // NOTE(0913vision): A new 구역 opens its name for typing as soon as its row
  // shows, so the rename is asked before the row comes; one that never comes
  // takes the request back.
  if (item.kind === 'header') useHeaderRename.getState().request(item.id);
  const done = insertItem(item, before, {
    focus: focus && item.kind !== 'header',
    announcement: announcement ? {name: announcement, report} : undefined,
  }).then(result => {
    if (!result.ok && result.error.reason !== 'write-failed') {
      const rename = useHeaderRename.getState();
      if (rename.requested === item.id) rename.clear();
      return result;
    }
    if (hasSlides(item) && 'passage' in item) {
      rememberBiblePassage({
        ref: item.passage.ref,
        translation: item.passage.translation,
      });
    }
    if (edit) openInPrep({kind: 'item', itemId: item.id});
    return result;
  });
  runEdit(done, report);
}

/** Puts a library song in the 예배 순서. */
export function insertLibrarySong(
  songId: SongId,
  before: ServiceItemId | null,
  {
    report,
    focus = false,
    announce = false,
  }: {
    readonly report: Report;
    readonly focus?: boolean;
    readonly announce?: boolean;
  },
): void {
  const api = window.llp;
  if (api !== undefined) {
    runEdit(
      insertSong(api, songId, {
        before,
        focus,
        announce: announce ? report : undefined,
      }),
      report,
    );
  }
}

/**
 * Puts a library song after the 예배 순서 row chosen last, and answers with the
 * result for a caller that shows it.
 */
export function insertSelectedSong(
  api: Pick<LlpApi, 'songs'>,
  songId: SongId,
  announce?: Report,
): Promise<OpenServiceResult> {
  return insertSong(api, songId, {before: rowAfterSelected(), announce});
}
