import {SERVICE_LIMITS} from '@core/schema/services/service';
import type {ServiceRow} from '@core/presentation';
import {createServiceItemId} from '@core/schema/common/ids';
import {insertLibrarySong} from '@renderer/session/service/insertIntoOrder';
import {moveItems} from '@renderer/session/service/serviceOrderEdits';
import type {useOrderEdits} from './useOrderEdits';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import {usePaletteInsert} from '../../items/usePaletteInsert';
import {
  AUDIO_BACKGROUND_REASON,
  addMediaToOrder,
} from '@renderer/features/media/addMediaSelection';
import type {useServiceItemSelection} from '../useServiceItemSelection';
import {useServiceOrderDrag} from './useServiceOrderDrag';

function itemIdOrEnd(id: string | null) {
  return id === null ? null : createServiceItemId(id);
}

/**
 * What can be dragged onto the 예배 순서: its own rows, which move in 준비,
 * songs of the library, and, where 예배 요소 is beside the table, its elements
 * and media.
 */
export function useOrderDrop({
  rows,
  workspace,
  editable,
  takesNewItems,
  takesMedia,
  selection,
  runFocusedEdit,
  onProblem,
}: {
  readonly rows: readonly ServiceRow[];
  readonly workspace: ListWorkspace;
  readonly editable: boolean;
  /** The 준비 table with 예배 요소 beside it takes elements and media. */
  readonly takesNewItems: boolean;
  readonly takesMedia: boolean;
  readonly selection: ReturnType<typeof useServiceItemSelection>;
  readonly runFocusedEdit: ReturnType<typeof useOrderEdits>['runFocusedEdit'];
  readonly onProblem: (notice: Notice) => void;
}) {
  const palette = usePaletteInsert(onProblem);
  const drag = useServiceOrderDrag({
    enabled: editable,
    onAudio: () =>
      onProblem(warningNotice('media:add-audio', AUDIO_BACKGROUND_REASON)),
    availableSlots: SERVICE_LIMITS.items - rows.length,
    allowReorder: workspace === 'prep',
    rows,
    selected: selection.selected,
    select: id => selection.replace([id], id),
    onMove: (ids, before) =>
      runFocusedEdit(() =>
        moveItems(ids.map(createServiceItemId), itemIdOrEnd(before)),
      ),
    onElement: takesNewItems
      ? (key, before) => palette.insert(key, {before})
      : undefined,
    onMedia: takesMedia
      ? (media, before) =>
          addMediaToOrder(media, itemIdOrEnd(before), {report: onProblem})
      : undefined,
    onCopy: (songId, before) =>
      insertLibrarySong(songId, itemIdOrEnd(before), {report: onProblem}),
  });
  return {...drag, dialog: palette.dialog};
}
