import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import type {SongId} from '@core/schema/common/ids';
import type {LibraryFocus} from './useLibraryFocus';
import {
  undoTimeline,
  undoFailure,
  type UndoOwner,
} from '@renderer/platform/undo/undoTimeline';
import type {Notice} from '@renderer/ui/popups/notices';
import type {LibraryApi} from './useLibrary';

/** Each list edit owns one timeline entry, including a whole drag or folder removal. */
export function recordLibraryStep(
  replay: (kind: 'undo' | 'redo', current: () => boolean) => Promise<boolean>,
) {
  let applied = true;
  let running = false;
  const owner: UndoOwner = {
    replay: async (kind, report, current = historyFocusRequest()) => {
      if (running || applied !== (kind === 'undo')) return false;
      running = true;
      try {
        if (await replay(kind, current)) {
          applied = kind === 'redo';
          return true;
        }
      } catch (error: unknown) {
        console.error('Could not replay a library edit:', error);
      } finally {
        running = false;
      }
      report(undoFailure(kind, '라이브러리'));
      return false;
    },
  };
  undoTimeline.record(owner);
  return (report: (notice: Notice) => void): void => {
    owner
      .replay('undo', report)
      .then(done => {
        if (done) undoTimeline.drop(owner);
      })
      .catch(console.error);
  };
}

export function recordAddedSong(
  api: LibraryApi,
  focus: LibraryFocus | undefined,
  {source, copy}: {readonly source: SongId; readonly copy: SongId},
) {
  recordLibraryStep(async (kind, current) => {
    const result = await api.content.edit(
      kind === 'undo'
        ? {type: 'song.delete', songId: copy}
        : {type: 'content.undoDelete', area: 'song', id: copy},
    );
    const done = result.ok
      ? !result.value.noUndo
      : result.error.reason === 'write-failed';
    if (done && current()) focus?.choose(kind === 'undo' ? source : copy);
    return done;
  });
}
