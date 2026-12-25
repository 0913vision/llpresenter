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
import {warningNotice, type Notice} from '@renderer/ui/popups/notices';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {useApiSettingsDocument} from '@renderer/platform/documents/useSettingsDocument';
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

interface FolderOptions {
  readonly api: LibraryApi;
  readonly songs: readonly LibrarySong[];
  readonly selected: SongId | null;
  readonly onProblem: (notice: Notice) => void;
  readonly clearQuery: () => void;
}

/** Follows main's folders and owns the panel's expansion and edit controls. */
export function useLibraryFolders({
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
  useEffect(() => {
    if (selectedFolder !== undefined) expand(setExpanded, selectedFolder);
  }, [selected, selectedFolder]);

  const edit = async (command: ContentEdit): Promise<boolean> => {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      const result = await api.content.edit(command);
      if (result.ok) return true;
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

  const remove = (folder: string, confirmed: boolean): void => {
    setConfirm(null);
    edit({type: 'library.folder.delete', folder, confirmed}).catch(
      (error: unknown) =>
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
          onClose: () => setDraft(null),
          onCommit: async name => {
            if (draft.folder === null) {
              return edit({
                type: 'library.folder.create',
                name,
                sort: draft.sort ?? 'title',
              });
            }
            const saved = await edit({
              type: 'library.folder.rename',
              folder: draft.folder,
              name,
            });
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
      edit({type: 'library.folder.sort', folder, sort}).catch(
        (error: unknown) =>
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
      edit({type: 'library.folder.move', folder, songs: ids}).catch(
        (error: unknown) =>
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

export type LibraryFolders = ReturnType<typeof useLibraryFolders>;
