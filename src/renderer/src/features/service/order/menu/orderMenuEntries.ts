import {useThemes} from '@renderer/platform/documents/themes';
import {BUILT_IN_THEMES} from '@core/theme';
import {orderEditReason} from '@renderer/session/service/orderReasons';
import {mediaItem} from '@renderer/platform/documents/media';
import {useShow} from '@renderer/session/show/showStore';
import {liveItemReason} from '@renderer/session/service/liveGuard';
import type {ServiceRow} from '@core/presentation';
import {orderedSelection} from '@core/common/selectionOrder';
import type {SongId} from '@core/schema/common/ids';
import {editorTask} from '@renderer/platform/editorTask';
import type {MenuEntry, MenuAnchor} from '@renderer/ui/menus/menuModel';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import {canMoveItems} from '../orderRows';
import {fitOrderMenu, serviceOrderMenuEntries} from './serviceOrderMenu';
import type {ServiceTableParts} from '../serviceTableParts';
import type {useOrderEdits} from '../edits/useOrderEdits';
import type {useServiceItemClipboard} from '../edits/useServiceItemClipboard';
import type {useServiceItemSelection} from '../useServiceItemSelection';
import type {useServiceSongMenu} from './useServiceSongMenu';

/** The row the item menu is open on, in the service it was opened in. */
export interface OrderMenuTarget {
  readonly id: string;
  readonly serviceId: string | null;
  readonly anchor: MenuAnchor;
}

/**
 * The entries of the item menu of the 예배 순서 on `target`: song, move,
 * clipboard and row commands for the chosen rows, and the table's own for
 * one row. Each entry closes the menu before it acts.
 */
export function orderMenuEntries(
  target: OrderMenuTarget,
  {
    rows,
    workspace,
    editable,
    mediaEditable = editable,
    full,
    serviceId,
    edits,
    selection,
    clipboard,
    songMenu,
    table,
    openOrderEditor,
    renameAfterMenu,
    onOpenPrep,
    onShowInLibrary,
    setMenu,
  }: {
    readonly rows: readonly ServiceRow[];
    readonly workspace: ListWorkspace;
    readonly editable: boolean;
    readonly mediaEditable?: boolean;
    readonly full: boolean;
    readonly serviceId: string | null;
    readonly edits: ReturnType<typeof useOrderEdits>;
    readonly selection: ReturnType<typeof useServiceItemSelection>;
    readonly clipboard: ReturnType<typeof useServiceItemClipboard>;
    readonly songMenu: ReturnType<typeof useServiceSongMenu>;
    readonly table: ServiceTableParts | undefined;
    readonly openOrderEditor: (id: string | null) => boolean;
    readonly renameAfterMenu: (target: {
      id: string;
      serviceId: string | null;
    }) => void;
    readonly onOpenPrep:
      ((itemId: string, position?: number) => void) | undefined;
    readonly onShowInLibrary: ((songId: SongId) => void) | undefined;
    readonly setMenu: (menu: null) => void;
  },
): readonly MenuEntry[] {
  const row = rows.find(value => value.id === target.id);
  if (row === undefined) return [];
  const ids = edits.targets(target.id);
  const count = ids.length;
  const slide = useShow
    .getState()
    .tiles[row.id]?.find(
      tile => tile.slide.background?.kind === 'media',
    )?.slide;
  const background = slide?.background;
  const media =
    row.kind === 'media' && background?.kind === 'media'
      ? mediaItem(background.media)
      : undefined;
  const closing = (run: () => void) => (): void => {
    run();
    setMenu(null);
  };
  const entries: readonly MenuEntry[] = [
    ...serviceOrderMenuEntries({
      row,
      editable,
      mediaEnd:
        media?.kind === 'video' || media?.kind === 'image'
          ? {
              kind: media.kind,
              editable: mediaEditable,
              current:
                background?.kind === 'media' && background.loop === true
                  ? 'loop'
                  : 'stop',
              change: end => {
                edits.setMediaLoop(ids, end === 'loop');
                setMenu(null);
              },
            }
          : undefined,
      mediaStart:
        media?.kind === 'video' || media?.kind === 'image'
          ? {
              kind: media.kind,
              editable: mediaEditable,
              autoplay:
                background?.kind === 'media' && background.autoplay === true,
              change: autoplay => {
                edits.setMediaAutoplay(ids, autoplay);
                setMenu(null);
              },
            }
          : undefined,
      mediaTheme:
        slide !== undefined
          ? {
              current: slide.theme,
              themes: useThemes.getState().themes?.themes ?? BUILT_IN_THEMES,
              reason: orderEditReason(mediaEditable),
              change: theme => {
                edits.setMediaTheme(ids, theme);
                setMenu(null);
              },
            }
          : undefined,
      editSong:
        workspace === 'prep'
          ? {
              editSong: closing(() => openOrderEditor(target.id)),
            }
          : undefined,
      song: {
        save: songMenu.save,
        reload: songMenu.reload,
        reason: songMenu.reason,
        busyLabel: songMenu.busyLabel,
        locked: songMenu.locked,
        showInLibrary:
          songMenu.songId && onShowInLibrary
            ? closing(() => {
                if (songMenu.songId) onShowInLibrary(songMenu.songId);
              })
            : undefined,
      },
      openInPrep:
        workspace === 'show' && onOpenPrep !== undefined
          ? closing(() => onOpenPrep(target.id))
          : undefined,
      rename: closing(() =>
        renameAfterMenu({id: target.id, serviceId: target.serviceId}),
      ),
      full,
      moveUpReason: canMoveItems(rows, ids, 'up') ? undefined : '맨 위입니다.',
      moveDownReason: canMoveItems(rows, ids, 'down')
        ? undefined
        : '맨 아래입니다.',
      clipboard: {
        copy: closing(() =>
          editorTask(
            clipboard.copy(
              selection.selected.has(target.id)
                ? selection.selected
                : new Set([target.id]),
            ),
          ),
        ),
        paste: closing(() => editorTask(clipboard.paste(target.id))),
        copyReason:
          window.llp === undefined || serviceId === null
            ? '현재 상태에서는 예배 순서를 불러올 수 없습니다.'
            : undefined,
        pasteReason: clipboard.pasteReason,
      },
      duplicate: closing(() => edits.duplicate(ids)),
      moveUp: closing(() => edits.moveItems(ids, 'up', target.id)),
      moveDown: closing(() => edits.moveItems(ids, 'down', target.id)),
      remove: closing(() => edits.remove(ids)),
      removeReason: liveItemReason(ids),
    }),
    ...(count === 1 ? (table?.menuFor?.(row) ?? []) : []),
  ];
  if (workspace === 'show') {
    return entries.filter(
      entry =>
        entry.kind === 'item' &&
        (entry.id === 'end' ||
          entry.id === 'media-start' ||
          entry.id === 'media-theme'),
    );
  }
  return fitOrderMenu(entries, {
    workspace,
    count,
    copies: orderedSelection(rows, new Set(ids), row => row.kind === 'header')
      .length,
  });
}
