import {useBundleSelection} from '@renderer/session/bundleSelection';
import {transferBundle} from '@renderer/session/bundle';
import {
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useLayoutEffect,
  useState,
  type JSX,
} from 'react';
import {CommandScope} from '@renderer/ui/keys/commandDispatcher';
import type {SongId} from '@core/schema/common/ids';
import {contentDeleteHistory} from '@renderer/platform/undo/contentDeleteHistory';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {
  contextMenuAnchor,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {useReflow} from '@renderer/ui/panels/useReflow';
import {Button} from '@renderer/ui/buttons/Button';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  Panel,
  PanelActions,
  PanelBody,
  PanelHeader,
  PanelFooter,
  PanelTabs,
  PanelTitle,
  PanelTools,
} from '@renderer/ui/panels/Panel';
import {PanelAction} from '@renderer/ui/panels/PanelActionSlot';
import {TextField} from '@renderer/ui/fields/TextField';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {AlertDialog} from '@renderer/ui/popups/AlertDialog';
import {SONG_TITLE_LIMIT, songTitleReason} from '@core/songs';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {useLibraryFocus} from './useLibraryFocus';
import {LibraryList} from './LibraryList';
import {useLibrary, type LibraryApi, type LibrarySelection} from './useLibrary';
import {DelayedBusyMark} from '@renderer/ui/tiles/BusyMark';
import styles from './LibraryPanel.module.css';
import {libraryMenuEntries, songChangeReason} from './libraryMenuEntries';
import {SongBackupDialog, useBackupReason} from './SongBackupDialog';
import {useLibraryServices} from './useLibraryServices';
import {useSongDelete, useSongKeys} from './useSongCommands';
import {useSongDraft} from '../draft';
import {
  menuAvailability,
  type MenuAnchor,
  type MenuItem,
} from '@renderer/ui/menus/menuModel';
import {isHymnFolder, type FolderSort} from '@core/schema/songs/libraryFolders';
import {NEW_FOLDER, useLibraryFolders} from './useLibraryFolders';

interface FolderMenu {
  readonly anchor: MenuAnchor;
  readonly mode: 'add' | 'context';
  readonly folder: string | null;
}

export interface LibraryPanelProps {
  readonly api: LibraryApi;
  readonly onScoreChange?: ((score: true | undefined) => void) | undefined;
  readonly navigating?: boolean | undefined;
  /**
   * Inside 준비's palette, whose own title row is the 라이브러리 tab: no title
   * row of its own, and 새 곡 goes to the palette's row.
   */
  readonly embedded?: boolean | undefined;
  /**
   * A song the host asks to choose, each ask with a new `turn`, as 실행 취소
   * bringing a deleted song back to 준비's list.
   */
  readonly chosen?:
    {readonly songId: SongId | null; readonly turn: number} | undefined;
  /** Opens the editor; after creation the host focuses its title field. */
  readonly onOpenSong: (selection: LibrarySelection) => void;
  readonly onSelectSong?: ((songId: SongId) => void) | undefined;
  readonly onNewSong?: (() => void) | undefined;
  readonly onImportScore?: (() => void) | undefined;
  readonly onNewHymn?: (() => void) | undefined;
  readonly beforeOpen?: ((open: () => void) => void) | undefined;
  /** The workspace host merges problems into its one notification list. */
  readonly onProblem: (notice: Notice) => void;
}

/** The independent library panel; the workspace host mounts it beside its editor. */
export function LibraryPanel({
  api,
  navigating = false,
  onScoreChange,
  embedded = false,
  chosen,
  onOpenSong,
  onSelectSong,
  onNewSong,
  onNewHymn,
  onImportScore,
  beforeOpen,
  onProblem,
}: LibraryPanelProps): JSX.Element {
  const [score, setScore] = useState<true | undefined>(undefined);
  useLayoutEffect(() => {
    onScoreChange?.(score);
  }, [score, onScoreChange]);
  const focus = useLibraryFocus();
  const library = useLibrary(api, onOpenSong, {
    onProblem,
    score,
    focus,
    navigating,
    beforeOpen,
  });
  const folders = useLibraryFolders({
    focus,
    api,
    songs: library.songs,
    selected: library.selected,
    onProblem,
    clearQuery: () => library.setQuery(''),
  });
  const serviceMenu = useLibraryServices(api, onProblem);
  const createSong = (): void => {
    if (onNewSong) onNewSong();
    else library.create().catch(() => library.report('create'));
  };
  const open = (
    id: SongId,
    position?: number,
    mode: 'edit' | 'preview' = 'edit',
  ): void => {
    const proceed = (): void => {
      library.open(id, position, mode).catch(() => library.report('open'));
    };
    if (beforeOpen === undefined) proceed();
    else beforeOpen(proceed);
  };
  // NOTE(0913vision): In 라이브러리 the list chooses the song the editor has
  // open, however it was opened (실행 취소 bringing a song back, 라이브러리에서
  // 보기), so the list and the editor never show two songs.
  const chooseAsked = useEffectEvent((id: SongId): void => {
    library.setQuery('');
    library.select(id);
  });
  useEffect(() => {
    if (chosen?.songId != null) chooseAsked(chosen.songId);
  }, [chosen?.turn, chosen?.songId]);
  const openSongId = useSongDraft(view => view.draft?.song.id ?? null);
  const openScore = useSongDraft(view => view.draft?.song.score);
  const [lastOpen, setLastOpen] = useState<SongId | null>(null);
  if (navigating && openSongId !== lastOpen) {
    setLastOpen(openSongId);
    if (openSongId !== null) setScore(openScore);
  }
  const scope = use(CommandScope);
  const chooseOpenSong = useEffectEvent((id: SongId | null): void => {
    if (library.selected === id) return;
    if (id !== null && !library.visible.some(row => row.song.id === id)) {
      library.setQuery('');
    }
    library.select(id);
  });
  useEffect(() => {
    if (navigating && scope === 'visible') chooseOpenSong(openSongId);
  }, [navigating, openSongId, scope]);
  const [menu, setMenu] = useState<{id: SongId; anchor: MenuAnchor} | null>(
    null,
  );
  const [folderMenu, setFolderMenu] = useState<FolderMenu | null>(null);
  const afterMenu = useMenuHandoff(
    menu !== null || folderMenu !== null,
    (run: () => void) => run(),
  );
  const openFolderMenu = (
    event: ContextMenuEvent,
    folder: string | null,
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    setFolderMenu({mode: 'context', anchor: contextMenuAnchor(event), folder});
  };
  const [renaming, setRenaming] = useState<SongId | null>(null);
  const startRename = (id: SongId): void => {
    const song = library.songs.find(song => song.id === id);
    if (
      song &&
      songChangeReason(song, library.busy || serviceMenu.busy) === undefined
    ) {
      setRenaming(id);
    }
  };
  const renameAfterMenu = useMenuHandoff(menu !== null, startRename);
  const renamed = library.songs.find(song => song.id === renaming);
  const listArea = useRef<HTMLDivElement>(null);
  const history = contentDeleteHistory(api.content, 'songs');
  useUndoKeys(listArea);
  useReflow(listArea, {
    ids: library.visible.map(row => row.song.id),
    selector: '[role="option"][data-value]',
    attribute: 'data-value',
    scope: 'library',
  });
  const songDelete = useSongDelete({
    focus,
    library,
    history,
    api,
    onProblem,
    menuOpen: menu !== null,
  });
  const deleteAfterMenu = songDelete.afterMenu;
  useSongKeys({
    list: listArea,
    library,
    serviceBusy: serviceMenu.busy,
    remove: songDelete.remove,
    folders: score ? undefined : folders,
  });
  const menuSong = library.songs.find(song => song.id === menu?.id);
  const [backup, setBackup] = useState<typeof menuSong>();
  const backupReason = useBackupReason(api, menuSong);
  const newFolder: MenuItem = {
    kind: 'item',
    id: 'new-folder',
    label: NEW_FOLDER,
    icon: 'folder',
    ...menuAvailability(folders.createReason),
    onSelect: () => afterMenu(folders.create),
  };
  const addButton = (
    <IconButton
      icon="plus"
      label="추가"
      menu
      expanded={folderMenu?.mode === 'add'}
      disabled={library.loading}
      onClick={event =>
        setFolderMenu({
          anchor: {kind: 'element', element: event.currentTarget},
          mode: 'add',
          folder: null,
        })
      }
    />
  );
  return (
    <>
      <Panel label="라이브러리" className={styles.panel}>
        {embedded ? (
          <PanelAction>{score ? null : addButton}</PanelAction>
        ) : (
          <PanelHeader>
            <PanelTitle title="라이브러리" />
            <PanelActions>{score ? null : addButton}</PanelActions>
          </PanelHeader>
        )}
        <PanelTools>
          <PanelTabs
            tabs={[
              {value: 'songs', label: '곡'},
              {value: 'scores', label: '악보'},
            ]}
            value={score ? 'scores' : 'songs'}
            onChange={value => {
              library.setQuery('');
              setScore(value === 'scores' ? true : undefined);
            }}
          />
          {score && onImportScore ? (
            <Button data-library-add icon="plus" onClick={onImportScore}>
              악보 가져오기…
            </Button>
          ) : null}
        </PanelTools>
        <PanelTools>
          <TextField
            icon="search"
            aria-label="라이브러리 검색"
            placeholder="제목, 가사, 초성"
            clearable
            block
            value={library.query}
            onChange={library.setQuery}
          />
        </PanelTools>
        <PanelBody
          tab={score ? 'scores' : 'songs'}
          variant="flush"
          className={styles.body}
        >
          <div
            className={styles.list}
            aria-busy={library.loading || library.searching}
            ref={listArea}
            onContextMenu={event => {
              if (!score && !event.defaultPrevented) {
                openFolderMenu(event, null);
              }
            }}
          >
            {library.searching ? (
              <div className={styles.searching}>
                <DelayedBusyMark label="검색 중" />
              </div>
            ) : null}
            {!library.searching &&
            library.visible.length === 0 &&
            (library.query !== '' ||
              score ||
              (folders.names.length === 0 && folders.draft === null)) &&
            (library.query === '' ? library.listed : library.searched) ? (
              <EmptyState
                text={
                  library.query === '' && score
                    ? '악보 없음'
                    : library.query === ''
                      ? '곡 없음'
                      : '검색 결과 없음'
                }
              />
            ) : null}
            <LibraryList
              focus={focus}
              rows={library.visible}
              score={score}
              {...(score
                ? {}
                : {folders: {...folders, onMenu: openFolderMenu}})}
              searching={library.query !== ''}
              loading={library.searching}
              selected={library.selected}
              onSelect={id => {
                if (navigating) open(id, undefined, 'preview');
                else {
                  library.select(id);
                  onSelectSong?.(id);
                }
              }}
              onOpen={open}
              onRename={startRename}
              renaming={
                renamed === undefined
                  ? undefined
                  : {
                      id: renamed.id,
                      handlers: {
                        cancelBlank: true,
                        maxLength: SONG_TITLE_LIMIT,
                        validate: value =>
                          songTitleReason(value, renamed.id, library.songs),
                        onClose: () => setRenaming(null),
                        onCommit: title => library.rename(renamed.id, title),
                      },
                    }
              }
              onNavigate={id => {
                if (navigating) open(id, undefined, 'preview');
                else library.select(id);
              }}
              onContextMenu={(event, id) => {
                event.preventDefault();
                library.select(id);
                setMenu({
                  id,
                  anchor: contextMenuAnchor(event),
                });
              }}
            />
          </div>
        </PanelBody>
        <PanelFooter count={library.songs.length} />
      </Panel>
      {menu && menuSong ? (
        <Menu
          context
          label={score ? '악보 메뉴' : '곡 메뉴'}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={[
            ...libraryMenuEntries({
              song: menuSong,
              appendDisabledReason: serviceMenu.disabledReason,
              busy: library.busy || serviceMenu.busy,
              open: () => {
                open(menuSong.id);
              },
              append: () => {
                serviceMenu
                  .append(menuSong.id)
                  .catch((cause: unknown) =>
                    console.error('Could not append the library song:', cause),
                  );
              },
              duplicate: () => afterMenu(() => library.duplicate(menuSong.id)),
              remove: () => deleteAfterMenu(menuSong),
              rename: () => renameAfterMenu(menuSong.id),
              backupReason,
              backup: () => afterMenu(() => setBackup(menuSong)),
              reveal: () => api.library.revealSong(menuSong.id),
              exportBundle: () => {
                const {songs} = useBundleSelection.getState();
                transferBundle(
                  {
                    kind: 'songs',
                    songs: songs.includes(menuSong.id) ? songs : [menuSong.id],
                  },
                  onProblem,
                ).catch(console.error);
              },
            }),
            ...(score ? [] : [newFolder]),
          ]}
        />
      ) : null}
      {backup ? (
        <SongBackupDialog
          api={api}
          song={backup}
          busy={library.busy}
          onClose={() => setBackup(undefined)}
          onOpen={(song, time) => {
            setBackup(undefined);
            library.copyBackup(song, time);
          }}
          onProblem={onProblem}
        />
      ) : null}
      {folderMenu === null ? null : (
        <Menu
          context={folderMenu.mode === 'context'}
          label={folderMenu.mode === 'add' ? '라이브러리 추가' : '폴더 메뉴'}
          anchor={folderMenu.anchor}
          onClose={() => setFolderMenu(null)}
          entries={folderMenuEntries(folderMenu, newFolder, {
            createSong: () => afterMenu(createSong),
            createHymn:
              onNewHymn === undefined ? undefined : () => afterMenu(onNewHymn),
            songBusy: library.busy,
            folderBusy: folders.busy,
            sortOf: folders.sortOf,
            sort: (folder, sort) =>
              afterMenu(() => folders.setSort(folder, sort)),
            rename: folder => afterMenu(() => folders.rename(folder)),
            remove: folder => afterMenu(() => folders.delete(folder)),
          })}
        />
      )}
      {folders.confirm === null ? null : (
        <AlertDialog
          icon="folder"
          title={`‘${folders.confirm}’ 폴더를 삭제하시겠습니까?`}
          meta={['폴더 안의 곡은 라이브러리 최상위로 이동합니다.']}
          initialFocus="cancel"
          onCancel={folders.cancelDelete}
          actions={[
            {label: '삭제', primary: true, onSelect: folders.confirmDelete},
          ]}
        />
      )}
    </>
  );
}

interface FolderMenuActions {
  readonly createSong: () => void;
  readonly createHymn: (() => void) | undefined;
  readonly songBusy: boolean;
  readonly folderBusy: boolean;
  readonly sortOf: (folder: string) => FolderSort;
  readonly sort: (folder: string, sort: FolderSort) => void;
  readonly rename: (folder: string) => void;
  readonly remove: (folder: string) => void;
}

function folderMenuEntries(
  menu: FolderMenu,
  newFolder: MenuItem,
  actions: FolderMenuActions,
): readonly MenuItem[] {
  if (menu.mode === 'add') {
    const songBusy = actions.songBusy ? '곡을 변경하는 중입니다.' : undefined;
    const hymn: MenuItem = {
      kind: 'item',
      id: 'new-hymn',
      label: '새 찬송가…',
      icon: 'song',
      onSelect: () => actions.createHymn?.(),
      ...menuAvailability(songBusy),
    };
    return [
      {
        kind: 'item',
        id: 'new-song',
        label: '새 곡',
        icon: 'song',
        onSelect: actions.createSong,
        ...menuAvailability(songBusy),
      },
      ...(actions.createHymn === undefined ? [] : [hymn]),
      newFolder,
    ];
  }
  const {folder} = menu;
  if (folder === null || isHymnFolder(folder)) return [newFolder];
  const availability = menuAvailability(
    actions.folderBusy ? '폴더를 변경하는 중입니다.' : undefined,
  );
  return [
    newFolder,
    {
      kind: 'item',
      id: 'sort-folder',
      label: '정렬',
      ...availability,
      submenu: [
        {
          kind: 'item',
          id: 'sort-title',
          label: '제목순',
          check: 'radio',
          checked: actions.sortOf(folder) === 'title',
          onSelect: () => actions.sort(folder, 'title'),
        },
        {
          kind: 'item',
          id: 'sort-hymn',
          label: '장 번호순',
          check: 'radio',
          checked: actions.sortOf(folder) === 'hymn',
          onSelect: () => actions.sort(folder, 'hymn'),
        },
      ],
    },
    {
      kind: 'item',
      id: 'rename-folder',
      meta: 'Enter',
      label: '이름 바꾸기',
      icon: 'edit',
      onSelect: () => actions.rename(folder),
      ...availability,
    },
    {
      kind: 'item',
      id: 'delete-folder',
      command: 'edit.delete',
      label: '삭제',
      icon: 'trash',
      danger: true,
      onSelect: () => actions.remove(folder),
      ...availability,
    },
  ];
}
