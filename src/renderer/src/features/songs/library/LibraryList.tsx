import {type JSX, type KeyboardEvent} from 'react';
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
import {ListRow} from '@renderer/ui/lists/ListRow';
import {
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import styles from './LibraryPanel.module.css';
import {useDragClickGuard} from '@renderer/ui/lists/drag/useDragClickGuard';
import type {LibraryRow} from './librarySearch';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {classNames} from '@renderer/ui/classNames';
import {TruncatedText} from '@renderer/ui/text/TruncatedText';
import {LibraryFolderDrop, LibraryFolderRow} from './LibraryFolderControls';
import type {DraftLibraryRow} from './libraryFoldersDraft';

const OVERSCAN = 4;
const INITIAL_ROWS = 12;

interface LibraryListProps {
  readonly rows: readonly DraftLibraryRow[];
  readonly selected: SongId | null;
  readonly onSelect: (id: SongId) => void;
  readonly onOpen: (id: SongId) => void;
  readonly onNavigate: (id: SongId) => void;
  readonly onContextMenu: (event: ContextMenuEvent, id: SongId) => void;
  readonly onFolder?: ((id: string) => void) | undefined;
  readonly onDropSong?: ((folder: string, song: SongId) => void) | undefined;
  readonly onFolderMenu?: ((event: ContextMenuEvent) => void) | undefined;
  readonly compact?: boolean | undefined;
}

function rowId(row: DraftLibraryRow): string {
  return 'folder' in row ? row.folder.id : row.song.id;
}

/** Keeps the full library scrollable while mounting only the visible rows. */
export function LibraryList({
  rows,
  selected,
  onSelect,
  onOpen,
  onNavigate,
  onContextMenu,
  onFolder,
  onDropSong,
  onFolderMenu,
  compact = false,
}: LibraryListProps): JSX.Element {
  const {viewport, start, end, view, measure, show} = useRowRange({
    count: rows.length,
    initialRows: INITIAL_ROWS,
    overscan: OVERSCAN,
  });
  const click = useDragClickGuard();
  const focusLater = useFocusOption(viewport);
  useShowSelected(
    rows.findIndex(row => rowId(row) === selected),
    view.row,
    show,
  );

  const navigate = (event: KeyboardEvent): void => {
    const target = optionKeyTarget(event, rows.map(rowId), selected);
    const next = target === undefined ? undefined : rows[target.index];
    if (target === undefined || next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    focusLater(target.id);
    show(target.index);
    if ('song' in next) onNavigate(next.song.id);
  };

  return (
    <div
      {...click.props}
      ref={viewport}
      className={styles.viewport}
      onScroll={measure}
      onKeyDownCapture={navigate}
    >
      <ListBox
        label="라이브러리 곡"
        selected={selected ?? undefined}
        onSelect={id => {
          const row = rows.find(row => rowId(row) === id);
          if (row === undefined) return;
          if ('song' in row) onSelect(row.song.id);
          else onFolder?.(id);
        }}
      >
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${start})`}}
        />
        {rows.slice(start, end).map(row =>
          'folder' in row ? (
            <div
              key={row.folder.id}
              onKeyDown={event => {
                if (takeMenuKey(event)) onFolderMenu?.(event);
              }}
            >
              <LibraryFolderDrop
                folder={row.folder}
                onSong={id => onDropSong?.(row.folder.id, id)}
              >
                <LibraryFolderRow {...row} />
              </LibraryFolderDrop>
            </div>
          ) : (
            <LibrarySongRow
              key={row.song.id}
              {...row}
              compact={compact}
              onOpen={onOpen}
              onContextMenu={onContextMenu}
            />
          ),
        )}
        <div
          aria-hidden="true"
          style={{height: `calc(var(--size-row) * ${rows.length - end})`}}
        />
      </ListBox>
    </div>
  );
}

function LibrarySongRow({
  song,
  line,
  folderName,
  nested,
  compact,
  onOpen,
  onContextMenu,
}: LibraryRow & {
  readonly folderName?: string;
  readonly nested?: boolean;
  readonly compact: boolean;
  readonly onOpen: LibraryListProps['onOpen'];
  readonly onContextMenu: LibraryListProps['onContextMenu'];
}): JSX.Element {
  return (
    <div
      draggable
      onDoubleClick={() => onOpen(song.id)}
      onContextMenu={event => onContextMenu(event, song.id)}
      onKeyDownCapture={event => {
        if (
          event.key === 'Enter' &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          onOpen(song.id);
          return;
        }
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
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData(SONG_DRAG_MIME, result.value);
      }}
    >
      <ListRow
        value={song.id}
        icon="song"
        title={song.title}
        className={classNames(
          nested === true && styles.nestedSong,
          compact && styles.compactSong,
        )}
        accessibleName={
          folderName === undefined ? undefined : `${song.title}, ${folderName}`
        }
        meta={
          folderName === undefined && !compact
            ? `슬라이드 ${song.slideCount}개`
            : undefined
        }
        reason={line}
        end={
          folderName === undefined ? undefined : (
            <TruncatedText text={folderName} className={styles.folderName} />
          )
        }
      />
    </div>
  );
}
