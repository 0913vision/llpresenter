import {useEffect, useEffectEvent, useMemo, useRef, useState} from 'react';
import {followLatest} from '@core/common/followLatest';
import {freeName} from '@core/common/freeName';
import type {SongId} from '@core/schema/common/ids';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import {
  LIBRARY_FOLDER_LIMIT,
  LIBRARY_FOLDER_NAME_LIMIT,
  isHymnFolder,
  type FolderSort,
  libraryFolderNameFault,
} from '@core/schema/songs/libraryFolders';
import type {ContentEdit} from '@core/schema/services/contentEdit';
import {deleteNotice} from '@renderer/ui/popups/deleteNotice';
import {historyFocusRequest} from '@renderer/platform/undo/historyFocus';
import {recordLibraryStep} from './libraryHistory';
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {useApiSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
import type {LibraryFocus} from './useLibraryFocus';
import type {LibraryApi} from './useLibrary';

export const NEW_FOLDER = '새 폴더';

const nameReasons = {
  blank: '폴더 이름을 입력하십시오.',
  long: `폴더 이름은 ${LIBRARY_FOLDER_NAME_LIMIT}자까지 입력할 수 있습니다.`,
  characters: 'Windows에서 폴더 이름에 사용할 수 없는 문자가 있습니다.',
  ending: '폴더 이름은 공백이나 마침표로 끝날 수 없습니다.',
  reserved: '이 이름은 폴더 이름으로 사용할 수 없습니다.',
};

interface FolderDraft {
  readonly folder: string | null;
  readonly name: string;
  readonly sort?: FolderSort;
}

type FolderEdit = Extract<ContentEdit, {type: `library.folder.${string}`}>;

interface FolderOptions {
  readonly focus: LibraryFocus;
  readonly api: LibraryApi;
  readonly songs: readonly LibrarySong[];
  readonly selected: SongId | null;
  readonly onProblem: (notice: Notice) => void;
  readonly clearQuery: () => void;
}

/** Follows main's folders and owns the panel's expansion and edit controls. */
export function useLibraryFolders({
  focus,
  api,
  songs,
  selected,
  onProblem,
  clearQuery,
}: FolderOptions) {
  const settingsApi = useMemo(
    () => (api.settings === undefined ? undefined : {settings: api.settings}),
    [api.settings],
  );
  const preferences = useApiSettingsDocument({
    api: settingsApi,
    name: 'preferences',
    title: '환경설정',
  });
  const sortOf = (folder: string): FolderSort =>
    isHymnFolder(folder)
      ? 'hymn'
      : (preferences?.value.libraryFolderSorts?.find(
          row => row.folder === folder,
        )?.sort ?? 'title');
  const [names, setNames] = useState<readonly string[]>([]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<FolderDraft | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const loadFailed = useEffectEvent(() =>
    onProblem(
      warningNotice('library:folder-list', '폴더를 불러오지 못했습니다.'),
    ),
  );
  useEffect(
    () =>
      followLatest(
        {read: api.library.folders, subscribe: api.library.subscribeFolders},
        {
          apply: next => {
            setNames(next);
            setExpanded(
              current => new Set(next.filter(name => current.has(name))),
            );
          },
          failed: (error, pushed) => {
            console.error('Could not read library folders:', error);
            if (!pushed) loadFailed();
          },
        },
      ),
    [api.library],
  );

  const selectedFolder = songs.find(song => song.id === selected)?.folder;
  const requestedFolder = songs.find(
    song => song.id === focus.request?.id,
  )?.folder;
  useEffect(() => {
    if (requestedFolder !== undefined) expand(setExpanded, requestedFolder);
  }, [requestedFolder]);
  useEffect(() => {
    if (selectedFolder !== undefined) expand(setExpanded, selectedFolder);
  }, [selected, selectedFolder]);

  const edit = async (
    command: FolderEdit,
    inverse?: FolderEdit,
    current = historyFocusRequest(),
  ): Promise<boolean> => {
    if (pending.current) return false;
    const after = focusAfter(command, focus);
    pending.current = true;
    setBusy(true);
    try {
      const result = await api.content.edit(command);
      if (result.ok || result.error.reason === 'write-failed') {
        if (!result.ok) {
          onProblem(
            warningNotice(
              'library:folder-save',
              '폴더 설정을 저장하지 못했습니다.',
            ),
          );
        }
        record(command, inverse);
        if (current()) after();
        return true;
      }
      console.error('Could not change a library folder:', result.error);
    } catch (error: unknown) {
      console.error('Could not change a library folder:', error);
    } finally {
      pending.current = false;
      setBusy(false);
    }
    onProblem(
      warningNotice('library:folder-edit', '폴더 변경을 완료하지 못했습니다.'),
    );
    return false;
  };

  const record = (command: FolderEdit, inverse?: FolderEdit): void => {
    if (!inverse) return;
    const undo = recordLibraryStep((kind, current) =>
      edit(kind === 'undo' ? inverse : command, undefined, current),
    );
    if (command.type !== 'library.folder.delete') return;
    const name = command.folder;
    onProblem(
      deleteNotice(
        {key: `folder:deleted:${name}`, name},
        () => undo(onProblem),
        close =>
          api.library.subscribeFolders(next => {
            if (next.includes(name)) close();
          }),
      ),
    );
  };

  const remove = (folder: string, confirmed: boolean): void => {
    setConfirm(null);
    edit(
      {type: 'library.folder.delete', folder, confirmed},
      {
        type: 'library.folder.restore',
        name: folder,
        sort: sortOf(folder),
        songs: songs
          .filter(song => song.folder === folder)
          .map(song => song.id),
      },
    ).catch((error: unknown) =>
      console.error('Could not finish deleting a library folder:', error),
    );
  };

  const editor: RenameContract | undefined =
    draft === null
      ? undefined
      : {
          cancelBlank: draft.folder !== null,
          maxLength: LIBRARY_FOLDER_NAME_LIMIT,
          preserveWhitespace: true,
          commitsUnchanged: draft.folder === null,
          validate: name => {
            const fault = libraryFolderNameFault(name);
            if (fault !== undefined) return nameReasons[fault];
            const full = names.some(
              other =>
                other !== draft.folder &&
                other.toUpperCase() === name.toUpperCase(),
            );
            return full ? '같은 이름의 폴더가 있습니다.' : undefined;
          },
          onKeyboardClose: name => {
            if (draft.folder !== null) focus.choose(`folder:${name}`);
          },
          onClose: () => setDraft(null),
          onCommit: async name => {
            if (draft.folder === null) {
              return edit(
                {
                  type: 'library.folder.create',
                  name,
                  sort: draft.sort ?? 'title',
                },
                {type: 'library.folder.delete', folder: name, confirmed: false},
              );
            }
            const saved = await edit(
              {
                type: 'library.folder.rename',
                folder: draft.folder,
                name,
              },
              {type: 'library.folder.rename', folder: name, name: draft.folder},
            );
            if (saved && expanded.has(draft.folder)) expand(setExpanded, name);
            return saved;
          },
        };

  return {
    names,
    sortOf,
    setDraftSort: (sort: FolderSort) =>
      setDraft(current => (current === null ? null : {...current, sort})),
    setSort: (folder: string, sort: FolderSort) => {
      const previous = sortOf(folder);
      if (previous === sort) return;
      edit(
        {type: 'library.folder.sort', folder, sort},
        {type: 'library.folder.sort', folder, sort: previous},
      ).catch((error: unknown) =>
        console.error('Could not finish sorting library songs:', error),
      );
    },
    expanded,
    draft,
    editor,
    busy,
    confirm,
    cancelDelete: () => setConfirm(null),
    confirmDelete: () => {
      if (confirm !== null) remove(confirm, true);
    },
    toggle: (folder: string) =>
      setExpanded(current => {
        const next = new Set(current);
        if (!next.delete(folder)) next.add(folder);
        return next;
      }),
    createReason: busy
      ? '폴더를 변경하는 중입니다.'
      : names.length >= LIBRARY_FOLDER_LIMIT
        ? '폴더 수가 한도에 도달했습니다.'
        : undefined,
    create: () => {
      clearQuery();
      setDraft({folder: null, name: freeName(NEW_FOLDER, new Set(names))});
    },
    rename: (folder: string) => {
      if (busy || isHymnFolder(folder)) return;
      clearQuery();
      setDraft({folder, name: folder});
    },
    delete: (folder: string) => {
      if (isHymnFolder(folder)) return;
      if (songs.some(song => song.folder === folder)) setConfirm(folder);
      else remove(folder, false);
    },
    move: (folder: string | null, ids: readonly SongId[]) => {
      if (folder !== null) expand(setExpanded, folder);
      const moves = songs
        .filter(
          song => ids.includes(song.id) && (song.folder ?? null) !== folder,
        )
        .map(song => ({id: song.id, folder: song.folder ?? null}));
      if (moves.length === 0) return;
      edit(
        {type: 'library.folder.move', folder, songs: ids},
        {
          type: 'library.folder.distribute',
          moves,
        },
      ).catch((error: unknown) =>
        console.error('Could not finish moving library songs:', error),
      );
    },
  };
}

function expand(
  setExpanded: (
    update: (current: ReadonlySet<string>) => ReadonlySet<string>,
  ) => void,
  name: string,
): void {
  setExpanded(current =>
    current.has(name) ? current : new Set([...current, name]),
  );
}

function focusAfter(command: FolderEdit, focus: LibraryFocus): () => void {
  switch (command.type) {
    case 'library.folder.delete':
      return focus.removal(`folder:${command.folder}`);
    case 'library.folder.create':
    case 'library.folder.rename':
    case 'library.folder.restore':
      return () => focus.choose(`folder:${command.name}`);
    case 'library.folder.sort':
      return () => focus.choose(`folder:${command.folder}`);
    case 'library.folder.move':
      return () => {
        if (command.songs[0]) focus.choose(command.songs[0]);
      };
    case 'library.folder.distribute':
      return () => {
        if (command.moves[0]) focus.choose(command.moves[0].id);
      };
  }
}

export type LibraryFolders = ReturnType<typeof useLibraryFolders>;
