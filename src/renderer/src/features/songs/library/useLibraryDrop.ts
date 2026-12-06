import {useState, type DragEvent} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {
  LIBRARY_SONGS_DRAG_MIME,
  readLibrarySongsDrag,
} from '@core/schema/songs/libraryFolders';

interface LibraryDropOptions {
  readonly enabled: boolean;
  readonly move: (songs: readonly SongId[]) => void;
  readonly acceptsTarget?: (target: EventTarget) => boolean;
}

/** Gives a folder or the library viewport feedback for a library song drag. */
export function useLibraryDrop({
  enabled,
  move,
  acceptsTarget,
}: LibraryDropOptions) {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent): boolean =>
    enabled &&
    event.dataTransfer.types.includes(LIBRARY_SONGS_DRAG_MIME) &&
    (acceptsTarget?.(event.target) ?? true);
  return {
    over: enabled && over,
    props: {
      onDragOver: (event: DragEvent): void => {
        const allowed = accepts(event);
        setOver(allowed);
        if (!allowed) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      },
      onDragLeave: (event: DragEvent): void => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setOver(false);
        }
      },
      onDragEnd: (): void => setOver(false),
      onDrop: (event: DragEvent): void => {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        const songs = readLibrarySongsDrag(
          event.dataTransfer.getData(LIBRARY_SONGS_DRAG_MIME),
        );
        if (songs.ok) move(songs.value);
      },
    },
  };
}
