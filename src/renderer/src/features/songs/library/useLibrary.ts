import type {Song} from '@core/schema/songs/song';
import {versionName} from '@core/common/versionName';
import {useCallback, useEffect, useRef, useState} from 'react';
import {compareSongTitles, compareSongList} from '@core/hymns';
import type {LlpApi} from '@contracts/ipc/api';
import type {
  LibrarySong,
  SongDocument,
} from '@core/schema/services/contentDocuments';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {SongId} from '@core/schema/common/ids';
import {
  warningNotice,
  trashedNotice,
  type Notice,
  type NoticeAction,
} from '@renderer/ui/popups/notices';
import type {LibraryFocus} from './useLibraryFocus';
import {recordAddedSong, recordLibraryStep} from './libraryHistory';
import {SONG_TITLE_LIMIT, normalizeSongTitle, songWords} from '@core/songs';
import {useLibrarySearch} from './useLibrarySearch';
import {
  createSong,
  deleteSong,
  duplicateSong,
  saveCopy,
  renameSong,
  type SongCommandContext,
} from './songCommands';
import {failureReasonLines} from '@renderer/platform/problemReasons';

/** The parts of the app API that the library uses. */
export type LibraryApi = Pick<LlpApi, 'songs' | 'content' | 'services'> &
  Partial<Pick<LlpApi, 'settings'>> & {
    readonly library: Pick<
      LlpApi['library'],
      'versions' | 'search' | 'revealSong' | 'folders' | 'subscribeFolders'
    >;
  };

/**
 * The song open in the library, with whether its title field takes the focus
 * and its place in the list, when known.
 */
export interface LibrarySelection {
  readonly preview?: boolean;
  readonly document: SongDocument;
  readonly focusTitle: boolean;
  readonly position?: number | undefined;
}

function problemTitles(score?: true) {
  const words = songWords(score);
  return {
    load: '라이브러리를 불러오지 못했습니다.',
    search: '라이브러리에서 검색하지 못했습니다.',
    open: `${words.object} 열지 못했습니다.`,
    missing: `${words.object} 열지 못했습니다.`,
    create: `새 ${words.object} 만들지 못했습니다.`,
    delete: `${words.object} 삭제하지 못했습니다.`,
    save: `${words.name} 파일을 저장하지 못했습니다.`,
    change: `${words.object} 변경하지 못했습니다.`,
  };
}

function loadAction(onSelect: () => void): NoticeAction {
  return {icon: 'refresh', label: '다시 불러오기', onSelect};
}

type LibraryProblem = keyof ReturnType<typeof problemTitles>;

/** Reports a library problem as a warning card, with an action when given. */
function useLibraryReport(
  onProblem: (notice: Notice) => void,
  score?: true,
): (cause: LibraryProblem, action?: NoticeAction, reason?: string) => void {
  const problemHandler = useRef(onProblem);
  useEffect(() => {
    problemHandler.current = onProblem;
  }, [onProblem]);
  return useCallback(
    (cause: LibraryProblem, action?: NoticeAction, reason?: string) => {
      // NOTE(0913vision): The handler belongs to the app, not to this panel,
      // so a failure that ends after the panel is gone still gets its card.
      const notice = warningNotice(
        `library:${cause}`,
        problemTitles(score)[cause],
        cause === 'missing'
          ? [
              `선택한 ${songWords(score).subject} 라이브러리에 없습니다. 라이브러리에서 다시 고르십시오.`,
            ]
          : reason === undefined
            ? undefined
            : failureReasonLines(reason),
      );
      problemHandler.current(
        action === undefined ? notice : {...notice, actions: [action]},
      );
    },
    [score],
  );
}

/**
 * Runs one song edit at a time with the panel busy; a second edit asked while
 * one runs is answered with its fallback at once.
 */
function useEditLock(
  report: (cause: LibraryProblem) => void,
  isActive: () => boolean,
) {
  const [busy, setBusy] = useState(false);
  const editing = useRef(false);
  /** Runs `run`; when it throws, `failure` is reported and `fallback` answered. */
  const runEdit = async <T>(
    failure: LibraryProblem,
    fallback: T,
    run: () => Promise<T>,
  ): Promise<T> => {
    if (editing.current) return fallback;
    editing.current = true;
    setBusy(true);
    try {
      return await run();
    } catch {
      report(failure);
      return fallback;
    } finally {
      editing.current = false;
      if (isActive()) setBusy(false);
    }
  };
  const isEditing = useCallback((): boolean => editing.current, []);
  return {busy, isEditing, runEdit};
}

/** Owns this panel's reads and edits; main remains the source of song data. */
export function useLibrary(
  api: LibraryApi,
  onOpenSong: (selection: LibrarySelection) => void,
  {
    onProblem,
    score,
    focus,
    navigating,
    beforeOpen,
  }: {
    readonly onProblem: (notice: Notice) => void;
    readonly score?: true | undefined;
    readonly focus?: LibraryFocus;
    readonly navigating?: boolean;
    readonly beforeOpen?: ((proceed: () => void) => void) | undefined;
  },
) {
  const [songs, setSongs] = useState<readonly LibrarySong[]>([]);
  const [selected, setSelected] = useState<SongId | null>(null);
  const [loading, setLoading] = useState(true);
  const [listed, setListed] = useState(false);
  const alive = useRef(false);
  const rows = useRef<readonly LibrarySong[]>([]);
  const requests = useRef({list: 0, open: 0});
  const opening = useRef<string | null>(null);
  const isActive = useCallback(() => alive.current, []);
  const report = useLibraryReport(onProblem, score);
  const {busy, isEditing, runEdit} = useEditLock(report, isActive);

  const {again: searchAgain, ...search} = useLibrarySearch({
    api,
    songs,
    score,
    report,
    isActive,
  });

  const accept = useCallback(
    (entries: readonly LibrarySong[]) => {
      requests.current.list++;
      const sorted = entries
        .filter(entry => entry.score === score)
        .sort(score ? compareSongList : compareSongTitles);
      rows.current = sorted;
      setSongs(sorted);
      setLoading(false);
      setListed(true);
      setSelected(current =>
        sorted.some(song => song.id === current) ? current : null,
      );
      if (
        opening.current !== null &&
        !sorted.some(song => song.id === opening.current)
      ) {
        requests.current.open++;
        opening.current = null;
      }
    },
    [score],
  );

  const readList = useCallback(async () => {
    const version = ++requests.current.list;
    try {
      const entries = await api.songs.list();
      if (isActive() && version === requests.current.list) accept(entries);
    } catch {
      if (isActive() && version === requests.current.list) {
        setLoading(false);
        return false;
      }
    }
    return true;
  }, [api, accept, isActive]);

  const reload = useCallback(
    function retryLoad(): void {
      if (!isActive() || isEditing()) return;
      setLoading(true);
      readList().then(
        loaded => {
          if (!loaded) report('load', loadAction(retryLoad));
        },
        () => report('load', loadAction(retryLoad)),
      );
    },
    [isActive, isEditing, readList, report],
  );

  useEffect(() => {
    alive.current = true;
    const pending = requests.current;
    const stopList = api.songs.subscribeList(entries => {
      if (isActive()) accept(entries);
    });
    const stopSongs = api.songs.subscribe(searchAgain);
    reload();
    return () => {
      alive.current = false;
      pending.list++;
      pending.open++;
      stopList();
      stopSongs();
    };
  }, [api, accept, isActive, reload, searchAgain]);

  /**
   * Reads song `songId` and hands it to the editor, unless another open or
   * the end of the panel came first.
   */
  const openDocument = async (
    songId: string,
    version: number,
    selection: Omit<LibrarySelection, 'document'> & {
      readonly document?: SongDocument | undefined;
    },
  ): Promise<void> => {
    const document = selection.document ?? (await api.songs.get(songId));
    if (!isActive() || version !== requests.current.open) return;
    if (document === null) {
      report('missing');
      return;
    }
    setSelected(document.song.id);
    onOpenSong({...selection, document});
  };

  const open = async (
    songId: SongId,
    position?: number,
    mode: 'edit' | 'preview' = 'edit',
  ): Promise<void> => {
    const version = ++requests.current.open;
    opening.current = songId;
    setSelected(songId);
    try {
      await openDocument(songId, version, {
        focusTitle: false,
        ...(mode === 'preview' ? {preview: true} : {}),
        ...(position === undefined ? {} : {position}),
      });
    } catch {
      if (version === requests.current.open) report('open');
    }
  };

  const appliedId = (result: EditResult): string | null => {
    if (result.ok) return result.value.id;
    if (result.error.reason === 'write-failed') {
      report('save', undefined, result.error.reason);
      return result.error.applied.id;
    }
    report('change', undefined, result.error.reason);
    return null;
  };

  /** Reads the list again after an edit, so the change shows at once. */
  const relist = async (): Promise<void> => {
    if (!(await readList())) report('load', loadAction(reload));
  };
  const editable = (id: SongId): boolean =>
    rows.current.find(song => song.id === id)?.access === 'editable';

  const commands: SongCommandContext = {
    api,
    applied: appliedId,
    relist,
    isActive,
    missing: () => report('missing'),
  };

  const create = (): Promise<void> =>
    runEdit('create', undefined, async () => {
      search.change('');
      const version = ++requests.current.open;
      opening.current = null;
      const id = await createSong(commands);
      if (id !== null) await openDocument(id, version, {focusTitle: true});
    });

  const chooseCopyRow = async (
    id: SongId,
    created?: SongDocument,
  ): Promise<void> => {
    if (!isActive()) return;
    search.change('');
    if (navigating) {
      const version = ++requests.current.open;
      opening.current = id;
      await openDocument(id, version, {
        focusTitle: false,
        preview: true,
        document: created,
      });
      if (!isActive() || version !== requests.current.open) return;
    } else setSelected(id);
    focus?.choose(id);
  };

  const copy = (id: SongId, backup?: {song: Song; time: number}): void => {
    if (isEditing() || (!backup && !editable(id))) return;
    const proceed = (): void => {
      if (!isActive()) return;
      runEdit('create', undefined, async () => {
        const titles = rows.current.map(song => song.title);
        const copyId = backup
          ? await saveCopy(
              commands,
              backup.song,
              versionName(backup.song.title, backup.time, {
                taken: titles,
                maxLength: SONG_TITLE_LIMIT,
              }),
            )
          : await duplicateSong(commands, id, titles);
        if (copyId === null) return;
        const created = await api.songs.get(copyId);
        if (created !== null && isActive()) {
          recordAddedSong(api, chooseCopyRow, {
            source: id,
            copy: created.song.id,
          });
          await chooseCopyRow(created.song.id, created);
        }
      }).catch(() => report('create'));
    };
    if (navigating && beforeOpen) beforeOpen(proceed);
    else proceed();
  };

  const remove = async (id: SongId): Promise<boolean> =>
    editable(id) &&
    runEdit('delete', false, async () => {
      const name = rows.current.find(song => song.id === id)?.title;
      const removed = await deleteSong(commands, id);
      if (removed === 'no-undo') onProblem(trashedNotice(id, name));
      return removed === true;
    });

  const rename = async (id: SongId, title: string): Promise<boolean> =>
    editable(id) &&
    runEdit('change', false, async () => {
      const old = rows.current.find(song => song.id === id)?.title;
      if (old === undefined || !(await renameSong(commands, id, title))) {
        return false;
      }
      const next = normalizeSongTitle(title);
      if (old !== next) {
        recordLibraryStep(async kind => {
          const saved = await renameSong(
            commands,
            id,
            kind === 'undo' ? old : next,
          );
          if (saved) focus?.choose(id);
          return saved;
        });
        focus?.choose(id);
      }
      return true;
    });

  return {
    songs: songs.filter(song => song.score === score),
    visible: search.visible.filter(row => row.song.score === score),
    query: search.query,
    setQuery: search.change,
    selected,
    select: setSelected,
    clearSelection: (): void => {
      requests.current.open++;
      opening.current = null;
      setSelected(null);
    },
    loading,
    /** The song list has been read at least once, so an empty list is real. */
    listed,
    /** The search for the current query has answered. */
    searched: search.searched,
    searching: search.searching,
    busy,
    report,
    open,
    create,
    duplicate: (id: SongId) => copy(id),
    copyBackup: (song: Song, time: number) => copy(song.id, {song, time}),
    remove,
    rename,
  };
}

/**
 * What useLibrary returns: the songs, the selection and every action on them.
 */
export type Library = ReturnType<typeof useLibrary>;
