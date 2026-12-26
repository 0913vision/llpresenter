import {useRef, useState} from 'react';
import {useAlive} from '@renderer/ui/useAlive';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {chosenPlaylist} from './mediaEntries';
import type {MediaViewState} from './MediaViewProvider';

/** Creates a playlist, selects it and opens its name field when the list arrives. */
export function usePlaylistCreation(
  {library, view, choose}: MediaViewState,
  kind: 'media' | 'audio',
  onCreated?: (id: string) => void,
) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [focusAfterRename, setFocusAfterRename] = useState(false);
  const startRename = (id: string): void => {
    setFocusAfterRename(false);
    setRenaming(id);
  };
  const alive = useAlive();
  const pending = useRef(false);
  const [creating, setCreating] = useState(false);
  const create = (): void => {
    if (pending.current || disabledReason !== undefined) return;
    pending.current = true;
    setCreating(true);
    library
      .createPlaylist(kind)
      .then(id => {
        if (id === null || !alive.current) return;
        choose({kind, id});
        startRename(id);
        onCreated?.(id);
      })
      .catch((cause: unknown) => {
        console.error('Creating a playlist failed:', cause);
      })
      .finally(() => {
        pending.current = false;
        if (alive.current) setCreating(false);
      });
  };
  const disabledReason = creating
    ? '재생목록 만드는 중'
    : view.document === null
      ? '미디어 불러오는 중'
      : view.document.access === 'readOnly'
        ? NEWER_FILE_REASON
        : undefined;

  const renameOf = (id: string): RenameContract | undefined =>
    renaming === id
      ? {
          maxLength: MEDIA_LIMITS.name,
          onCommit: name => {
            const playlist = chosenPlaylist(view.document, {kind, id});
            return playlist === null
              ? false
              : library.renamePlaylist(playlist, name);
          },
          onKeyboardClose: () => setFocusAfterRename(true),
          onClose: () => setRenaming(null),
        }
      : undefined;

  return {
    create,
    disabledReason,
    busy: creating || view.document === null,
    renameOf,
    startRename,
    focusAfterRename,
  };
}
