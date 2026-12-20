import {songSlidesOf} from '@core/schema/songs/song';
import {useCallback, useRef, useState, type JSX} from 'react';
import type {SongId} from '@core/schema/common/ids';
import type {SongDocument} from '@core/schema/services/contentDocuments';
import type {Hymn} from '@core/schema/songs/hymn';
import {NewHymnDialog} from '@renderer/features/songs/NewHymnDialog';
import {PowerPointImportFlow} from '@renderer/features/songs/import/PowerPointImportFlow';
import {TextImportFlow} from '@renderer/features/songs/import/TextImportFlow';
import {SongDraftDialogs} from '@renderer/features/songs/SongDraftDialogs';
import {
  openNewHymn,
  openNewSong,
  openSongDraft,
  requestLeaveSong,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {openDeckAt} from '@renderer/features/slides/deckSelection';
import {openInLibrary} from '@renderer/session/prepTarget';
import type {Workspace} from '@renderer/platform/WorkspaceNavigation';
import {isLibrarySource} from '@renderer/session/show/showLibrary';
import {warningNotice} from '@renderer/ui/popups/notices';
import type {ControlSession} from './controlSession';
import {PowerPointImagesFlow} from './PowerPointImagesFlow';
import {editItemInPrep, type PrepBinding} from './workspaces/prepPanels';
import {useShow} from '@renderer/session/show/showStore';
import {logFailure} from '@renderer/platform/logFailure';
import {SONG_OPEN_FAILED} from '@renderer/features/songs/library/readLibrarySong';

/** Where 준비 imports songs from. */
export type ImportSource =
  'file' | 'clipboard' | 'powerpoint' | 'powerpoint-images';

/** What the window can open in 준비, and the surfaces that belong to it. */
export interface PrepActions {
  readonly prep: PrepBinding | undefined;
  /** A song waits to be saved for the first time. */
  readonly imported: boolean;
  readonly editingSong: boolean;
  readonly canImport: boolean;
  readonly importSong: (source: ImportSource) => void;
  /** 새 곡: opens 준비 and makes a song, as the library's plus does. */
  readonly newSong: () => void;
  readonly newHymn: () => void;
  readonly openSong: (songId: SongId, position?: number) => void;
  readonly revealSong: (songId: SongId) => Promise<void>;
  readonly onOpenPrep: (itemId: string, position?: number) => void;
  readonly surface: JSX.Element | null;
}

/**
 * Opens library songs in 라이브러리 and items in 준비, keeping an unsaved song
 * until it is decided. `workspace` is the one the window shows.
 */
export function usePrepActions(
  session: ControlSession,
  workspace: Workspace,
): PrepActions {
  const {api, report} = session;
  const [source, setSource] = useState<ImportSource | 'score' | null>(null);
  const [hymnDialog, setHymnDialog] = useState(false);
  const revealRequest = useRef(0);
  const done = useCallback(() => setSource(null), []);
  const draft = useSongDraft(view => view.draft);
  const songOpen = workspace === 'library';
  const failed = (songId: SongId, cause: unknown): void => {
    logFailure(api, `Could not open song ${songId} in 준비`, cause);
    report(warningNotice('prep:song-open', SONG_OPEN_FAILED));
  };
  const showSong = (
    document: SongDocument,
    position = 0,
    attach?: true,
  ): void => {
    openInLibrary(() => {
      openSongDraft(document);
      openDeckAt(document.song.id, songSlidesOf(document.song)[position]?.id);
      if (attach) setSource('score');
    }, requestLeaveSong);
  };
  const openSong = (songId: SongId, position = 0, attach?: true): void => {
    const request = ++revealRequest.current;
    api?.songs.get(songId).then(
      document => {
        if (request !== revealRequest.current) return;
        if (document === null) {
          failed(songId, new Error('The song is not in the library'));
          return;
        }
        showSong(document, position, attach);
      },
      (cause: unknown) => {
        if (request === revealRequest.current) failed(songId, cause);
      },
    );
  };
  const revealSong = async (songId: SongId): Promise<void> => {
    const request = ++revealRequest.current;
    const document = await api?.songs.get(songId);
    if (request !== revealRequest.current || document?.song.id !== songId) {
      return;
    }
    showSong(document);
  };
  const newSong = (): void => {
    revealRequest.current++;
    openInLibrary(openNewSong, requestLeaveSong);
  };
  const newHymn = (): void => setHymnDialog(true);
  const createHymn = (hymn: Hymn): void => {
    setHymnDialog(false);
    revealRequest.current++;
    openInLibrary(() => {
      const song = openNewHymn(hymn);
      if (song === null) return;
      openDeckAt(song.id, song.slides[0]?.id);
    }, requestLeaveSong);
  };
  const onOpenPrep = (itemId: string, position?: number): void => {
    const view = useShow.getState();
    if (isLibrarySource(view, itemId)) {
      openSong(view.librarySong.songId, position);
    } else editItemInPrep(itemId, position);
  };
  const imported = songOpen && draft !== null && draft.document === null;
  return {
    prep:
      api === undefined
        ? undefined
        : {
            api,
            onNewSong: newSong,
            onNewHymn: newHymn,
            openSong,
            attachScore: source === null ? () => setSource('score') : undefined,
            attachSongScore:
              source === null
                ? id => {
                    if (
                      useSongDraft.getState().draft?.song.id === id &&
                      songOpen
                    ) {
                      setSource('score');
                    } else openSong(id, 0, true);
                  }
                : undefined,
          },
    imported,
    editingSong: songOpen && draft !== null,
    canImport: api !== undefined && source === null,
    importSong: next => {
      if (api !== undefined && source === null) setSource(next);
    },
    newSong,
    newHymn,
    openSong,
    revealSong,
    onOpenPrep,
    surface:
      api === undefined ? null : (
        <>
          <SongDraftDialogs />
          {hymnDialog ? (
            <NewHymnDialog
              onCancel={() => setHymnDialog(false)}
              onCreate={createHymn}
            />
          ) : null}
          {source === 'powerpoint-images' || source === 'score' ? (
            <PowerPointImagesFlow
              api={api}
              onDone={done}
              onProblem={report}
              score={source === 'score'}
              onDismiss={session.dismiss}
            />
          ) : source === 'powerpoint' ? (
            <PowerPointImportFlow
              api={api}
              onDone={done}
              onProblem={report}
              onDismiss={session.dismiss}
            />
          ) : source === null ? null : (
            <TextImportFlow
              api={api}
              source={source}
              onDone={done}
              onProblem={report}
            />
          )}
        </>
      ),
  };
}
