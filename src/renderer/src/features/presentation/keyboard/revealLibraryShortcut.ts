import type {SongId} from '@core/schema/common/ids';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {isLibrarySource} from '@renderer/session/show/showLibrary';
import {useShow} from '@renderer/session/show/showStore';
import {scrolledSlideItem} from '@renderer/session/show/visibleSlideItem';

function librarySongOf(itemId: string | null): SongId | undefined {
  const view = useShow.getState();
  if (isLibrarySource(view, itemId)) return view.librarySong.songId;
  const row = view.rows.find(row => row.id === itemId);
  return row?.kind === 'song' && row.problem !== 'missing-song'
    ? row.song
    : undefined;
}

/** Opens the library song of the item shown in 진행 or 준비. */
export function useRevealLibraryShortcut(
  workspace: Workspace,
  shownItem: string | null,
  revealSong: ((songId: SongId) => Promise<void>) | undefined,
): void {
  useWindowShortcuts([
    {
      id: 'service.revealLibrary',
      when: () => workspace === 'show' || workspace === 'prep',
      run: () => {
        const itemId =
          workspace === 'show' ? (scrolledSlideItem() ?? shownItem) : shownItem;
        const songId = librarySongOf(itemId);
        if (songId !== undefined) return revealSong?.(songId);
        return undefined;
      },
    },
  ]);
}
