import {deleteNotice} from '@renderer/ui/popups/deleteNotice';
import type {Notice} from '@renderer/ui/popups/notices';
import type {RefObject} from 'react';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import type {contentDeleteHistory} from '@renderer/platform/undo/contentDeleteHistory';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {songChangeReason} from './libraryMenuEntries';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import type {LibraryFocus} from './useLibraryFocus';
import type {LibraryFolders} from './useLibraryFolders';
import {isHymnFolder} from '@core/schema/songs/libraryFolders';
import type {Library, LibraryApi} from './useLibrary';

/**
 * 복제 (Ctrl D) and 삭제 (Delete) in the library act on the song under the
 * focus; asked from the menu bar, with no key, on the selected song. 삭제 goes
 * as the row menu's does: at once, and 실행 취소 brings the song back.
 */
export function useSongKeys({
  list,
  library,
  serviceBusy,
  folders,
  remove,
}: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly library: Library;
  /** Whether a song is being added to the 예배 순서. */
  readonly serviceBusy: boolean;
  readonly folders: LibraryFolders | undefined;
  /** Deletes a song as the row menu's 삭제 does. */
  readonly remove: (song: LibrarySong) => void;
}): void {
  const target = (event?: KeyboardEvent): LibrarySong | undefined => {
    const place =
      event?.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-value]')
        : null;
    if (place !== null) {
      return list.current?.contains(place) === true
        ? library.songs.find(song => song.id === place.dataset['value'])
        : undefined;
    }
    return event === undefined
      ? library.songs.find(song => song.id === library.selected)
      : undefined;
  };
  const folderTarget = (event?: KeyboardEvent): string | undefined => {
    if (!folders || folders.busy || !(event?.target instanceof Element)) {
      return undefined;
    }
    const row = event.target.closest<HTMLElement>('[role="option"]');
    if (!row || !list.current?.contains(row)) return undefined;
    return folders.names.find(
      name => !isHymnFolder(name) && row.dataset['value'] === `folder:${name}`,
    );
  };
  const reason = (song: LibrarySong): string | undefined =>
    songChangeReason(song, library.busy || serviceBusy);
  useWindowShortcuts([
    {
      id: 'edit.duplicate',
      when: event => target(event) !== undefined,
      unavailable: () => {
        const song = target();
        return song === undefined ? undefined : reason(song);
      },
      run: event => {
        const song = target(event);
        if (song !== undefined && reason(song) === undefined) {
          library.duplicate(song.id);
        }
      },
    },
    {
      id: 'edit.delete',
      // NOTE(0913vision): 삭제 is offered in lists by their context, as the
      // media and 매크로 lists give it.
      context: 'service',
      when: event =>
        target(event) !== undefined || folderTarget(event) !== undefined,
      unavailable: () => {
        const song = target();
        return song === undefined ? undefined : reason(song);
      },
      run: event => {
        const song = target(event);
        if (song !== undefined && reason(song) === undefined) remove(song);
        const folder = folderTarget(event);
        if (folder !== undefined) folders?.delete(folder);
      },
    },
  ]);
}

/**
 * 삭제 of a library song: it goes at once, can come back with 실행 취소, and
 * the choice moves on to the next song (the one before at the end), as in the
 * 예배 순서, so the keyboard stays in the list. `remove` deletes now (the
 * Delete key); `afterMenu` deletes once the row menu has closed.
 */
export function useSongDelete({
  focus,
  library,
  history,
  onProblem,
  api,
  menuOpen,
}: {
  readonly focus: LibraryFocus;
  readonly library: Library;
  readonly history: ReturnType<typeof contentDeleteHistory>;
  readonly api: LibraryApi;
  readonly onProblem: (notice: Notice) => void;
  readonly menuOpen: boolean;
}): {
  readonly remove: (song: LibrarySong) => void;
  readonly afterMenu: (song: LibrarySong | null) => void;
} {
  const remove = (song: LibrarySong): void => {
    const stillThere = (): boolean =>
      !library.busy &&
      song.access === 'editable' &&
      library.songs.some(row => row.id === song.id);
    deleteSelection(1, stillThere, () => {
      const current = historyFocusRequest();
      const removedFocus = focus.removal(song.id);
      const removal = library
        .remove(song.id)
        .then(removed => {
          if (!removed) return false;
          if (current()) removedFocus();
          history.record('song', song.id, kind => {
            if (kind === 'undo') focus.choose(song.id);
            else removedFocus();
          });
          onProblem(
            deleteNotice(
              {key: `song:deleted:${song.id}`, name: song.title},
              () => {
                history
                  .restore('song', song.id)
                  .then(restored => {
                    if (!restored) library.report('delete');
                  })
                  .catch(() => library.report('delete'));
              },
              close =>
                api.songs.subscribeList(rows => {
                  if (rows.some(row => row.id === song.id)) close();
                }),
            ),
          );
          return true;
        })
        .catch(() => {
          library.report('delete');
          return false;
        });
      undoTimeline.trackDelete(removal);
    });
  };
  return {remove, afterMenu: useMenuHandoff<LibrarySong>(menuOpen, remove)};
}
