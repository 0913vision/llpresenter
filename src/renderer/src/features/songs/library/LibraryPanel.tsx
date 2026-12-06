import {useEffect, useEffectEvent, useRef, useState, type JSX} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {contentDeleteHistory} from '@renderer/platform/undo/contentDeleteHistory';
import {useUndoKeys} from '@renderer/platform/undo/useUndoKeys';
import {
  contextMenuAnchor,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {useReflow} from '@renderer/ui/panels/useReflow';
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
  PanelTools,
} from '@renderer/ui/panels/Panel';
import {PanelAction} from '@renderer/ui/panels/PanelActionSlot';
import {TextField} from '@renderer/ui/fields/TextField';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {RenameDialog} from '@renderer/ui/popups/RenameDialog';
import {SONG_TITLE_LIMIT, songTitleReason} from '@core/songs';
import {EmptyState} from '@renderer/ui/lists/EmptyState';
import {LibraryList} from './LibraryList';
import {useLibrary, type LibraryApi, type LibrarySelection} from './useLibrary';
import styles from './LibraryPanel.module.css';
import {libraryMenuEntries} from './libraryMenuEntries';
import {useLibraryServices} from './useLibraryServices';
import {useSongDelete, useSongKeys} from './useSongCommands';
import {useSongDraft} from '../draft';
import {menuAvailability, type MenuAnchor} from '@renderer/ui/menus/menuModel';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {draftLibraryRows} from './libraryFoldersDraft';
import {useLibraryFoldersDraft} from './useLibraryFoldersDraft';
import {
  LibraryCollections,
  NewLibraryFolder,
  newFolderLabel,
} from './LibraryFolderControls';

export interface LibraryPanelProps {
  readonly api: LibraryApi;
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
  readonly beforeOpen?: ((open: () => void) => void) | undefined;
  /** The workspace host merges problems into its one notification list. */
  readonly onProblem: (notice: Notice) => void;
}

/** The independent library panel; the workspace host mounts it beside its editor. */
export function LibraryPanel({
  api,
  navigating = false,
  embedded = false,
  chosen,
  onOpenSong,
  onSelectSong,
  onNewSong,
  beforeOpen,
  onProblem,
}: LibraryPanelProps): JSX.Element {
  const library = useLibrary(api, onOpenSong, onProblem);
  const serviceMenu = useLibraryServices(api, onProblem);
  const folders = useLibraryFoldersDraft();
  const [addMenu, setAddMenu] = useState<{
    anchor: MenuAnchor;
    context: boolean;
  } | null>(null);
  const createSong = (): void => {
    if (onNewSong) onNewSong();
    else library.create().catch(() => library.report('create'));
  };
  const open = (id: SongId, position?: number): void => {
    const proceed = (): void => {
      library.open(id, position).catch(() => library.report('open'));
    };
    if (beforeOpen === undefined) proceed();
    else beforeOpen(proceed);
  };
  // NOTE(0913vision): In 라이브러리 the list chooses the song the editor has
  // open, however it was opened (실행 취소 bringing a song back, 라이브러리에서
  // 보기), so the list and the editor never show two songs.
  const chooseAsked = useEffectEvent((id: SongId): void => {
    library.setQuery('');
    folders.revealSong(id);
    library.select(id);
  });
  useEffect(() => {
    if (chosen?.songId != null) chooseAsked(chosen.songId);
  }, [chosen?.turn, chosen?.songId]);
  const openSongId = useSongDraft(view => view.draft?.song.id ?? null);
  const chooseOpenSong = useEffectEvent((id: SongId): void => {
    if (library.selected === id) return;
    if (!library.visible.some(row => row.song.id === id)) {
      library.setQuery('');
    }
    folders.revealSong(id);
    library.select(id);
  });
  useEffect(() => {
    if (navigating && openSongId !== null) chooseOpenSong(openSongId);
  }, [navigating, openSongId]);
  const [menu, setMenu] = useState<{id: SongId; anchor: MenuAnchor} | null>(
    null,
  );
  const createFolderAfterMenu = useMenuHandoff(
    addMenu !== null || menu !== null,
    folders.setCreating,
  );
  const [renaming, setRenaming] = useState<SongId | null>(null);
  const renameAfterMenu = useMenuHandoff(menu !== null, setRenaming);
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
    list: listArea,
    library,
    history,
    menuOpen: menu !== null,
  });
  const deleteAfterMenu = songDelete.afterMenu;
  useSongKeys({
    list: listArea,
    library,
    serviceBusy: serviceMenu.busy,
    remove: songDelete.remove,
  });
  const menuSong = library.songs.find(song => song.id === menu?.id);
  const songUnavailable = library.busy || library.loading;
  const rows = draftLibraryRows({
    mode: folders.mode,
    rows: library.visible,
    folders: folders.folders,
    open: folders.open,
    collection: folders.collection,
    searching: library.query !== '',
  });
  const folderEntry =
    folders.mode === undefined
      ? undefined
      : {
          kind: 'item' as const,
          id: 'new-folder',
          icon: 'folder',
          label: newFolderLabel(folders.mode),
          onSelect: () => createFolderAfterMenu(true),
        };
  const openFolderMenu = (event: ContextMenuEvent): void => {
    if (folderEntry === undefined) return;
    event.preventDefault();
    setAddMenu({context: true, anchor: contextMenuAnchor(event)});
  };
  const dropSong = (folder: string, id: SongId): void => {
    if (library.songs.some(song => song.id === id)) {
      folders.dropSong(folder, id);
    }
  };
  const newSongButton =
    folders.mode === undefined ? (
      <IconButton
        icon="plus"
        label="새 곡"
        disabled={songUnavailable}
        onClick={createSong}
      />
    ) : (
      <IconButton
        icon="plus"
        label="라이브러리 추가"
        menu
        expanded={addMenu?.context === false}
        onClick={event =>
          setAddMenu({
            context: false,
            anchor: {kind: 'element', element: event.currentTarget},
          })
        }
      />
    );
  return (
    <>
      <Panel label="라이브러리" className={styles.panel}>
        {embedded ? (
          <PanelAction>{newSongButton}</PanelAction>
        ) : (
          <PanelHeader>
            <PanelTabs
              tabs={[{value: 'library', label: '라이브러리'}]}
              value="library"
              onChange={() => undefined}
            />
            <PanelActions>{newSongButton}</PanelActions>
          </PanelHeader>
        )}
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
        <PanelBody tab="library" variant="flush" className={styles.body}>
          {folders.mode === 'b' ? (
            <LibraryCollections
              folders={folders.folders}
              selected={library.query === '' ? folders.collection : undefined}
              onSelect={id => {
                library.setQuery('');
                folders.chooseCollection(id);
              }}
              onDrop={dropSong}
              onMenu={openFolderMenu}
            />
          ) : null}
          <div
            className={styles.list}
            aria-busy={library.loading}
            ref={listArea}
            onContextMenu={
              folderEntry === undefined
                ? undefined
                : event => {
                    if (!event.defaultPrevented) openFolderMenu(event);
                  }
            }
          >
            {rows.length === 0 &&
            (library.query === '' ? library.listed : library.searched) ? (
              <EmptyState
                text={library.query === '' ? '곡 없음' : '검색 결과 없음'}
              />
            ) : null}
            <LibraryList
              rows={rows}
              selected={library.selected}
              onSelect={id => {
                if (navigating) open(id);
                else {
                  library.select(id);
                  onSelectSong?.(id);
                }
              }}
              onOpen={open}
              onNavigate={library.select}
              onFolder={folders.toggleFolder}
              onDropSong={dropSong}
              onFolderMenu={openFolderMenu}
              compact={folders.mode === 'b'}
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
      {addMenu && folderEntry ? (
        <Menu
          context={addMenu.context}
          label="라이브러리 추가 메뉴"
          anchor={addMenu.anchor}
          onClose={() => setAddMenu(null)}
          entries={
            addMenu.context
              ? [folderEntry]
              : [
                  {
                    kind: 'item',
                    id: 'new-song',
                    icon: 'song',
                    label: '새 곡',
                    onSelect: createSong,
                    ...menuAvailability(
                      songUnavailable ? '작업 중' : undefined,
                    ),
                  },
                  folderEntry,
                ]
          }
        />
      ) : null}
      {folders.creating && folders.mode !== undefined ? (
        <NewLibraryFolder
          mode={folders.mode}
          folders={folders.folders}
          onCancel={() => folders.setCreating(false)}
          onCreate={name => {
            folders.createFolder(name);
            library.setQuery('');
          }}
        />
      ) : null}
      {menu && menuSong ? (
        <Menu
          context
          label="곡 메뉴"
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
              duplicate: () => {
                library
                  .duplicate(menuSong.id)
                  .catch(() => library.report('create'));
              },
              remove: () => deleteAfterMenu(menuSong),
              rename: () => renameAfterMenu(menuSong.id),
              reveal: () => api.library.revealSong(menuSong.id),
            }),
            ...(folderEntry === undefined
              ? []
              : [menuSeparator('folder-separator'), folderEntry]),
          ]}
        />
      ) : null}
      {renamed ? (
        <RenameDialog
          title="곡 이름 바꾸기"
          label="곡 제목"
          name={renamed.title}
          rename={{
            maxLength: SONG_TITLE_LIMIT,
            validate: value =>
              songTitleReason(value, renamed.id, library.songs),
            onClose: () => setRenaming(null),
            onCommit: title => library.rename(renamed.id, title),
          }}
        />
      ) : null}
    </>
  );
}
