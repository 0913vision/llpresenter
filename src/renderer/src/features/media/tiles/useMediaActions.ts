import {recordSelection} from '@core/common/undoHistory';
import {useState} from 'react';
import {mediaLoops} from '@core/media';
import type {MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import {rowAfterSelected} from '@renderer/session/service/insertIntoOrder';
import {sendMediaOutput} from '@renderer/session/show/itemOutput';
import {useOrderAddReason} from '@renderer/session/service/orderReasons';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import type {MenuEntry, MenuAnchor} from '@renderer/ui/menus/menuModel';
import {type Notice, warningNotice} from '@renderer/ui/popups/notices';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {useMediaDeleteFocus} from './mediaDeleteFocus';
import {chosenPlaylist, mediaName, type MediaEntry} from '../mediaEntries';
import {mediaTileMenuEntries, type MediaTileActions} from './mediaMenuEntries';
import {useMediaView} from '../MediaViewProvider';
import {addMediaToOrder} from '../addMediaSelection';
import type {useMediaPicks} from './useMediaPicks';

interface OpenMenu {
  readonly entries: readonly MenuEntry[];
  readonly anchor: MenuAnchor;
}

/** The name a tile shows: the file being copied, or the media's own. */
export function entryName(entry: MediaEntry): string {
  return entry.kind === 'copy' ? entry.job.fileName : mediaName(entry.item);
}

/**
 * What the tiles of the media view do: output, 다시 연결, 예배 순서에 넣기,
 * copy, delete, and the tile menu with its 이름 바꾸기.
 */
export function useMediaActions({
  entries,
  picks,
  workspace,
  onProblem,
  revealTile,
}: {
  readonly entries: readonly MediaEntry[];
  readonly picks: ReturnType<typeof useMediaPicks>;
  readonly workspace: 'show' | 'prep';
  readonly revealTile: (id: string | null) => void;
  readonly onProblem: (notice: Notice) => void;
}) {
  const {
    library,
    view,
    choice,
    changeFolder,
    select: setSelected,
  } = useMediaView();
  const addReason = useOrderAddReason();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [renaming, setRenaming] = useState<MediaItem | null>(null);
  const renameAfterMenu = useMenuHandoff(menu !== null, setRenaming);
  const playlist = chosenPlaylist(view.document, choice);
  const missing = (entry: MediaEntry): boolean =>
    entry.kind === 'media' && view.missing.has(entry.item.id);

  const {viewport, removeFromView} = useMediaDeleteFocus(entries, revealTile);
  const deleteItem = (item: MediaItem): void => {
    const deleted = picks.picked.has(item.id)
      ? (view.document?.value.items ?? []).filter(({id}) =>
          picks.picked.has(id),
        )
      : [item];
    deleteSelection(
      deleted.length,
      () =>
        view.document?.access === 'editable' &&
        view.document.value.items.some(value => value.id === item.id),
      () => {
        const before = recordSelection(
          entries,
          new Set(
            entries
              .filter(entry => picks.isChosen(entry.id))
              .map(entry => entry.id),
          ),
          item.id,
        );
        picks.clear();
        removeFromView(
          deleted.map(media => media.id),
          async () => {
            const results = await Promise.all(
              deleted.map(async media => {
                const removed = await library
                  .deleteMedia(media.id, mediaName(media), before)
                  .catch((cause: unknown) => {
                    console.error('Deleting media failed:', cause);
                    return false;
                  });
                return removed ? [media.id] : [];
              }),
            );
            return results.flat();
          },
        ).catch((cause: unknown) =>
          console.error('Deleting media failed:', cause),
        );
      },
    );
  };
  const deleteAfterMenu = useMenuHandoff(menu !== null, deleteItem);
  const relink = (mediaId: MediaId, name: string): void => {
    library.relink(mediaId, name).catch((cause: unknown) => {
      console.error('Media relink failed:', cause);
    });
  };
  const output = (at: number): void => {
    const entry = entries[at];
    if (
      entry?.kind !== 'media' ||
      entry.item.kind === 'audio' ||
      entry.copying !== undefined ||
      missing(entry)
    ) {
      return;
    }
    try {
      sendMediaOutput({
        mediaId: entry.item.id,
        loop: mediaLoops(entry.item),
        itemId: `media:${entry.item.id}`,
        title: entryName(entry),
      });
    } catch (cause: unknown) {
      console.error('Media output failed:', cause);
      onProblem(
        warningNotice('media-view:output', '미디어를 내보낼 수 없습니다.'),
      );
    }
  };
  const activate = (at: number): void => {
    const entry = entries[at];
    if (entry === undefined || entry.kind === 'copy') return;
    if (missing(entry)) relink(entry.item.id, entryName(entry));
    else if (workspace === 'show') output(at);
    else picks.select(entry.id);
  };
  const duplicateMedia = (mediaId: MediaId): void => {
    library
      .duplicateMedia(mediaId)
      .then(copyId => {
        if (copyId !== null) setSelected(copyId);
      })
      .catch((cause: unknown) => {
        console.error('Copying media failed:', cause);
      });
  };
  const tileActions = (entry: MediaEntry): MediaTileActions => {
    const chosen =
      entry.kind === 'media' && picks.isChosen(entry.id) ? picks.chosen : [];
    const hasVisual = chosen.some(item => item.kind !== 'audio');
    return {
      addSelection: hasVisual && chosen.length > 1,
      selectionMissing:
        hasVisual &&
        chosen.every(
          item => item.kind === 'audio' || view.missing.has(item.id),
        ),
      output: () => output(entries.findIndex(row => row.id === entry.id)),
      missing: missing(entry),
      editable: view.document?.access === 'editable',
      inPlaylist: playlist !== null,
      audioPlaylist: playlist?.kind === 'audio',
      addReason,
      addToService:
        workspace === 'show'
          ? undefined
          : mediaId => {
              if (addReason !== undefined) return;
              const ids =
                chosen.length > 0 ? chosen.map(item => item.id) : [mediaId];
              const {document, missing} = library.getSnapshot();
              addMediaToOrder(ids, rowAfterSelected(), {
                report: onProblem,
                snapshot: {
                  items: document?.value.items ?? [],
                  missing,
                },
              });
            },
      properties: setSelected,
      cancel: mediaId => {
        library.cancel(mediaId, entryName(entry)).catch((cause: unknown) => {
          console.error('Stopping a media copy failed:', cause);
        });
      },
      relink: mediaId => relink(mediaId, entryName(entry)),
      leave: mediaId => {
        if (playlist === null) return;
        removeFromView([mediaId], async () =>
          (await library.removeFromPlaylist(
            playlist,
            mediaId,
            entryName(entry),
          ))
            ? [mediaId]
            : [],
        ).catch((cause: unknown) =>
          console.error('Removing media from a playlist failed:', cause),
        );
      },
      duplicate: duplicateMedia,
      setProps: (id, change) => {
        library.updateProps(id, change).catch((cause: unknown) => {
          console.error('Changing media properties failed:', cause);
        });
      },
      remove: item => {
        deleteAfterMenu(item);
        setMenu(null);
      },
      reveal: mediaId => library.reveal(mediaId),
      rename: renameAfterMenu,
      folders: view.document?.folders ?? [],
      move: folder => {
        if (entry.kind !== 'media') return;
        const ids = picks.picked.has(entry.id)
          ? entries.flatMap(row =>
              row.kind === 'media' && picks.picked.has(row.id)
                ? [row.item.id]
                : [],
            )
          : [entry.item.id];
        changeFolder({kind: 'move', folder, ids}).catch((error: unknown) =>
          console.error('Changing media folders failed', error),
        );
      },
    };
  };
  /** Opens the menu of tile `at`, selecting it unless it is one of the picks. */
  const openMenu = (at: number, anchor: MenuAnchor): void => {
    const entry = entries[at];
    if (entry !== undefined && !picks.isChosen(entry.id)) {
      picks.select(entry.id);
    }
    const choices =
      entry === undefined
        ? []
        : mediaTileMenuEntries(entry, tileActions(entry));
    if (choices.length > 0) setMenu({entries: choices, anchor});
  };
  return {
    viewport,
    playlist,
    missing,
    menu,
    closeMenu: () => setMenu(null),
    renaming,
    closeRenaming: () => setRenaming(null),
    activate,
    output,
    openMenu,
    deleteItem,
    duplicateMedia,
  };
}
