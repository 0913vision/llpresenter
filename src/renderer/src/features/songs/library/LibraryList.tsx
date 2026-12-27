import {useBundleSelection} from '@renderer/session/bundleSelection';
import {useHistoryRows} from '@renderer/platform/undo/listHistory';
import {cancelHistoryFocus} from '@renderer/platform/undo/historyFocus';
import {focusTarget, type LibraryFocus} from './useLibraryFocus';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {takeRowEnter} from '@renderer/ui/lists/rowEnter';
import {
  useId,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import {
  optionKeyTarget,
  useFocusOption,
  useRowRange,
  useShowSelected,
} from '@renderer/ui/lists/selection/useRowRange';
import type {SongId} from '@core/schema/common/ids';
import {
  SONG_DRAG_MIME,
  serializeSongDragPayload,
} from '@core/schema/songs/songDrag';
import {compareSongList} from '@core/hymns';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {
  LIBRARY_MOVE_LIMIT,
  isHymnFolder,
  LIBRARY_SONGS_DRAG_MIME,
} from '@core/schema/songs/libraryFolders';
import {
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import styles from './LibraryPanel.module.css';
import {useDragClickGuard} from '@renderer/ui/lists/drag/useDragClickGuard';
import type {LibraryRow} from './librarySearch';
import {slideCountLabel} from '@renderer/ui/lists/slideCountLabel';
import {hymnListLabel} from '@core/schema/songs/hymn';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {LibraryFolderName, LibraryFolderRow} from './LibraryFolderRow';
import type {LibraryFolders} from './useLibraryFolders';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {selectionMoveKeys} from '@renderer/ui/lists/drag/reorder';
import {optionValueAt} from '@renderer/ui/lists/optionValue';
import {isInTextEntry} from '@renderer/ui/fields/textEntry';
import {useLibraryOrder} from './useLibraryOrder';
import {useLibraryDrop} from './useLibraryDrop';
import {classNames} from '@renderer/ui/classNames';

const OVERSCAN = 4;
const INITIAL_ROWS = 12;
const NEW = 'library:new-folder';
const NO_BATCH: ReadonlySet<SongId> = new Set();

type FolderList = Pick<
  LibraryFolders,
  | 'names'
  | 'expanded'
  | 'draft'
  | 'editor'
  | 'busy'
  | 'move'
  | 'toggle'
  | 'rename'
  | 'sortOf'
  | 'setDraftSort'
> & {
  readonly onMenu: (event: ContextMenuEvent, folder: string | null) => void;
};

export type TreeRow =
  | {
      readonly kind: 'song';
      readonly id: SongId;
      readonly row: LibraryRow;
      readonly indented?: true;
    }
  | {
      readonly kind: 'folder';
      readonly id: string;
      readonly folder: string;
    }
  | {readonly kind: 'edit'; readonly id: string; readonly name: string};

interface LibraryListProps {
  readonly focus?: LibraryFocus;
  readonly rows: readonly LibraryRow[];
  readonly score?: true | undefined;
  readonly selected: SongId | null;
  readonly onSelect: (id: SongId) => void;
  readonly onRename?: (id: SongId) => void;
  readonly renaming?:
    {readonly id: SongId; readonly handlers: RenameContract} | undefined;
  readonly onOpen: (id: SongId) => void;
  readonly onNavigate: (id: SongId) => void;
  readonly onContextMenu: (event: ContextMenuEvent, id: SongId) => void;
  readonly folders?: FolderList;
  readonly searching?: boolean;
  readonly loading?: boolean;
}

/** Keeps the full library scrollable while mounting only the visible rows. */
export function LibraryList({
  rows,
  score,
  focus,
  selected,
  onSelect,
  onOpen,
  onRename,
  renaming,
  onNavigate,
  onContextMenu,
  folders,
  searching = false,
  loading = false,
}: LibraryListProps): JSX.Element {
  const canMove =
    !searching && folders !== undefined && folders.names.length > 0;
  const sorted = useMemo(
    () => treeRows(rows, searching ? undefined : folders),
    [rows, searching, folders],
  );
  const [selectedFolder, setSelectedFolder] = useState<string>();
  const [batch, setBatch] = useState(NO_BATCH);
  const {tree, reorder, owner} = useLibraryOrder(sorted);
  const songIds = useMemo(
    () => tree.flatMap(row => (row.kind === 'song' ? [row.id] : [])),
    [tree],
  );
  const move = (folder: string | null, ids: readonly SongId[]): void => {
    setBatch(NO_BATCH);
    folders?.move(folder, ids);
  };
  const rootDrop = useLibraryDrop({
    enabled: canMove && !folders.busy,
    move: ids => move(null, ids),
    acceptsTarget: target =>
      target instanceof Element &&
      target.closest('[data-library-non-root]') === null,
  });
  const {viewport, start, end, view, measure, show, entryIndex} = useRowRange({
    count: tree.length,
    initialRows: INITIAL_ROWS,
    overscan: OVERSCAN,
  });
  const click = useDragClickGuard();
  const focusLater = useFocusOption(viewport);

  const restore = (id: string, ids: readonly string[]): void => {
    const song = songIds.find(item => item === id);
    if (song === undefined) return;
    setBatch(
      ids.length <= 1
        ? NO_BATCH
        : new Set(songIds.filter(item => ids.includes(item))),
    );
    setSelectedFolder(undefined);
    onNavigate(song);
    show(tree.findIndex(row => row.id === song));
  };
  const published = useRef<SongId[] | null>(null);
  useLayoutEffect(() => {
    const songs = batch.size
      ? songIds.filter(id => batch.has(id))
      : selected && songIds.includes(selected)
        ? [selected]
        : [];
    const current = useBundleSelection.getState().songs;
    if (
      current.length === songs.length &&
      songs.every((id, index) => current[index] === id)
    ) {
      return;
    }
    published.current = songs;
    useBundleSelection.setState({songs});
  }, [batch, selected, songIds]);
  useLayoutEffect(
    () => () => {
      if (useBundleSelection.getState().songs === published.current) {
        useBundleSelection.setState({songs: []});
      }
    },
    [],
  );
  const chosen = batch.size === 0 ? undefined : batch;
  useHistoryRows(owner, {
    rows: tree,
    selected,
    select: restore,
    root: viewport,
    chosen,
  });
  const listId = useId();
  const ownsRow = (event: globalThis.KeyboardEvent): boolean =>
    !searching &&
    !folders?.busy &&
    event.target instanceof Element &&
    event.target
      .closest('[data-library-order]')
      ?.getAttribute('data-library-order') === listId &&
    !isInTextEntry(event.target);
  useWindowShortcuts(
    selectionMoveKeys('library', ownsRow, (event, direction) => {
      const id = optionValueAt(event.target);
      const row = tree.find(item => item.id === id);
      if (row?.kind !== 'song') return;
      const chosen = batch.has(row.id) ? batch : new Set([row.id]);
      const index = reorder(row, chosen, direction);
      if (index === undefined) return;
      setBatch(chosen.size === 1 ? NO_BATCH : chosen);
      setSelectedFolder(undefined);
      if (selected !== row.id) onNavigate(row.id);
      focusLater(row.id);
      show(index);
    }),
  );
  const applyFocus = useEffectEvent(() => {
    if (!focus) return;
    const request = focus.request;
    if (request && !request.current()) {
      focus.clear();
      return;
    }
    if (!request || folders?.draft || renaming || loading) return;
    const index = focusTarget(tree, request);
    const row = tree[index];
    if (!row) {
      if (tree.length === 0 && request.removedAt !== undefined) {
        viewport.current
          ?.querySelector<HTMLElement>('[role="listbox"]')
          ?.focus({preventScroll: true});
        setSelectedFolder(undefined);
        focus.clear();
      }
      return;
    }
    show(index);
    const option = Array.from(
      viewport.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [],
    ).find(node => node.dataset['value'] === row.id);
    if (!option) return;
    setBatch(NO_BATCH);
    setSelectedFolder(row.kind === 'folder' ? row.id : undefined);
    if (row.kind === 'song' && selected !== row.id) onNavigate(row.id);
    if (!option.hasAttribute('tabindex')) option.setAttribute('tabindex', '-1');
    option.focus({preventScroll: true});
    focus.clear();
  });
  useLayoutEffect(() => {
    focus?.updateRows(tree);
    if (!focus?.request?.current()) return;
    // NOTE(0913vision): Let the list's tab stops settle before choosing a newly mounted option.
    let active = true;
    queueMicrotask(() => {
      if (active) applyFocus();
    });
    return () => {
      active = false;
    };
  }, [focus, tree, start, end, folders?.draft, renaming, loading]);
  const editIndex = tree.findIndex(row => row.kind === 'edit');
  const selectedId =
    selectedFolder && tree.some(row => row.id === selectedFolder)
      ? selectedFolder
      : selected;
  const selectedIndex = tree.findIndex(row => row.id === selectedId);
  useShowSelected(editIndex >= 0 ? editIndex : selectedIndex, view.row, show);

  const navigate = (event: KeyboardEvent): void => {
    const id = event.key === 'Enter' ? optionValueAt(event.target) : undefined;
    const row = id === undefined ? undefined : tree.find(row => row.id === id);
    if (row?.kind === 'folder' && folders) {
      const action = takeRowEnter(event);
      if (action === 'rename' && !folders.busy) folders.rename(row.folder);
      if (action === 'open') folders.toggle(row.folder);
      if (action !== undefined) return;
    }
    const target = optionKeyTarget(
      event,
      tree.filter(row => row.kind !== 'edit').map(row => row.id),
      selectedId,
    );
    const index = tree.findIndex(row => row.id === target?.id);
    const next = tree[index];
    if (target === undefined || next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    focusLater(target.id);
    show(index);
    setSelectedFolder(next.kind === 'folder' ? next.id : undefined);
    if (next.kind === 'song') {
      setBatch(NO_BATCH);
      onNavigate(next.id);
    }
  };

  const selectBatch = (event: MouseEvent, id: SongId): void => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    const start = selected === null ? -1 : songIds.indexOf(selected);
    const end = songIds.indexOf(id);
    if (event.shiftKey && start >= 0 && end >= 0) {
      const from = Math.min(start, end);
      const to = Math.max(start, end);
      setBatch(
        new Set(
          songIds.slice(from, Math.min(to + 1, from + LIBRARY_MOVE_LIMIT)),
        ),
      );
      return;
    }
    setBatch(current => {
      const next = new Set(
        current.size === 0 && selected !== null ? [selected] : current,
      );
      if (!next.delete(id) && next.size < LIBRARY_MOVE_LIMIT) next.add(id);
      return next;
    });
    if (selected === null) onNavigate(id);
  };

  return (
    <div
      {...click.props}
      {...rootDrop.props}
      data-library-order={listId}
      data-entry-index={entryIndex(selectedIndex)}
      ref={viewport}
      className={styles.viewport}
      data-root-drag-over={rootDrop.over || undefined}
      onScroll={measure}
      onKeyDownCapture={navigate}
    >
      <ListBox
        label={score ? '라이브러리 악보' : '라이브러리 곡'}
        selected={selectedId ?? undefined}
        focusableWhenEmpty={tree.length === 0}
        multiple={batch.size > 0}
        onSelect={id => {
          cancelHistoryFocus();
          const row = tree.find(row => row.id === id);
          setSelectedFolder(row?.kind === 'folder' ? row.id : undefined);
          if (row?.kind === 'song') {
            setBatch(NO_BATCH);
            onSelect(row.id);
          }
          if (row?.kind === 'folder') {
            folders?.toggle(row.folder);
          }
        }}
      >
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${start})`}}
        />
        {tree.slice(start, end).map(item => {
          if (item.kind === 'folder' && folders !== undefined) {
            return (
              <LibraryFolderRow
                key={item.id}
                id={item.id}
                folder={item.folder}
                expanded={folders.expanded.has(item.folder)}
                onMenu={folders.onMenu}
                onMove={move}
                busy={folders.busy}
              />
            );
          }
          if (item.kind === 'edit' && folders?.editor !== undefined) {
            return (
              <LibraryFolderName
                key={item.id}
                name={item.name}
                rename={folders.editor}
                sort={
                  folders.draft?.folder === null
                    ? (folders.draft.sort ?? 'title')
                    : undefined
                }
                onSort={folders.setDraftSort}
              />
            );
          }
          if (item.kind !== 'song') return null;
          const {song, line} = item.row;
          return (
            <div
              key={song.id}
              draggable
              data-library-non-root={item.indented}
              onClickCapture={event => selectBatch(event, song.id)}
              onDoubleClick={event => {
                if (!isInTextEntry(event.target)) onOpen(song.id);
              }}
              onContextMenu={event => onContextMenu(event, song.id)}
              onKeyDownCapture={event => {
                const action = takeRowEnter(event);
                if (action === 'rename') onRename?.(song.id);
                if (action === 'open') onOpen(song.id);
                if (action !== undefined) return;
                if (takeMenuKey(event)) onContextMenu(event, song.id);
              }}
              onDragStart={event => {
                const result = serializeSongDragPayload({
                  kind: 'song',
                  songId: song.id,
                });
                if (!result.ok) {
                  event.preventDefault();
                  return;
                }
                const moved =
                  canMove && batch.has(song.id)
                    ? songIds.filter(id => batch.has(id))
                    : [song.id];
                event.dataTransfer.effectAllowed = 'copy';
                if (canMove) {
                  event.dataTransfer.setData(
                    LIBRARY_SONGS_DRAG_MIME,
                    JSON.stringify(moved),
                  );
                  event.dataTransfer.effectAllowed =
                    moved.length > 1 ? 'move' : 'copyMove';
                }
                if (moved.length === 1) {
                  event.dataTransfer.setData(SONG_DRAG_MIME, result.value);
                }
              }}
            >
              <ListRow
                value={song.id}
                icon={song.score ? 'score' : 'song'}
                className={classNames(
                  styles.songRow,
                  canMove && styles.alignedRow,
                  item.indented === true && styles.folderChild,
                )}
                title={song.title}
                rename={
                  renaming?.id === song.id ? renaming.handlers : undefined
                }
                titleSuffix={
                  song.score && song.title === hymnListLabel(song.hymn)?.text
                    ? undefined
                    : hymnListLabel(song.hymn)
                }
                selected={batch.size === 0 ? undefined : batch.has(song.id)}
                meta={
                  searching ? (
                    <TruncatedText
                      text={
                        song.folder !== undefined && isHymnFolder(song.folder)
                          ? '찬송가'
                          : (song.folder ?? '최상위')
                      }
                      className={styles.folderLabel}
                    />
                  ) : (
                    slideCountLabel(song.slideCount)
                  )
                }
                reason={line}
              />
            </div>
          );
        })}
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${tree.length - end})`}}
        />
      </ListBox>
    </div>
  );
}

function treeRows(
  rows: readonly LibraryRow[],
  folders: FolderList | undefined,
): readonly TreeRow[] {
  const children = new Map<string, Array<Extract<TreeRow, {kind: 'song'}>>>();
  const root: TreeRow[] = [];
  const names = new Set(folders?.names);
  for (const row of rows) {
    const folder = row.song.folder;
    const item = {kind: 'song', id: row.song.id, row} as const;
    if (folder === undefined || !names.has(folder)) {
      root.push(item);
    } else {
      const group = children.get(folder) ?? [];
      group.push({...item, indented: true});
      children.set(folder, group);
    }
  }
  if (folders === undefined) return root;
  const tree: TreeRow[] = [];
  if (folders.draft && !names.has(folders.draft.folder ?? '')) {
    tree.push({
      kind: 'edit',
      id:
        folders.draft.folder === null ? NEW : `folder:${folders.draft.folder}`,
      name: folders.draft.name,
    });
  }
  for (const folder of folders.names) {
    const id = `folder:${folder}`;
    tree.push(
      folders.draft?.folder === folder
        ? {kind: 'edit', id, name: folders.draft.name}
        : {kind: 'folder', id, folder},
    );
    if (folders.expanded.has(folder)) {
      const group = children.get(folder) ?? [];
      if (folders.sortOf(folder) === 'hymn') {
        group.sort((a, b) => compareSongList(a.row.song, b.row.song));
      }
      tree.push(...group);
    }
  }
  return tree.concat(root);
}
