import {useState, type DragEvent, type JSX, type ReactNode} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {readSongDragData, SONG_DRAG_MIME} from '@core/schema/songs/songDrag';
import {Icon} from '@renderer/ui/Icon';
import {TextField} from '@renderer/ui/fields/TextField';
import {ListBox} from '@renderer/ui/lists/ListBox';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {Dialog} from '@renderer/ui/popups/Dialog';
import {
  DRAFT_FOLDER_NAME_LIMIT,
  draftFolderFull,
  draftFolderNameProblem,
  type DraftFolder,
  type FolderDraftMode,
} from './libraryFoldersDraft';
import styles from './LibraryPanel.module.css';

const ALL_SONGS = 'all';

export function newFolderLabel(mode: FolderDraftMode): string {
  return mode === 'a' ? '새 폴더' : '새 모음';
}

export function NewLibraryFolder({
  mode,
  folders,
  onCancel,
  onCreate,
}: {
  readonly mode: FolderDraftMode;
  readonly folders: readonly DraftFolder[];
  readonly onCancel: () => void;
  readonly onCreate: (name: string) => void;
}): JSX.Element {
  const [name, setName] = useState('');
  const problem = draftFolderNameProblem(mode, folders, name);
  return (
    <Dialog
      title={newFolderLabel(mode)}
      size="s"
      onCancel={onCancel}
      primary={{
        label: '만들기',
        disabled: problem !== undefined,
        title: name === '' ? undefined : problem,
        onSelect: () => onCreate(name),
      }}
    >
      <TextField
        aria-label={mode === 'a' ? '폴더 이름' : '모음 이름'}
        autoFocus
        block
        maxLength={DRAFT_FOLDER_NAME_LIMIT}
        value={name}
        onChange={setName}
        invalid={name !== '' && problem !== undefined}
        invalidReason={name === '' ? undefined : problem}
      />
    </Dialog>
  );
}

export function LibraryFolderDrop({
  children,
  folder,
  onSong,
}: {
  readonly children: ReactNode;
  readonly folder: DraftFolder;
  readonly onSong: (songId: SongId) => void;
}): JSX.Element {
  const [over, setOver] = useState(false);
  const full = draftFolderFull(folder);
  const onDrop = (event: DragEvent<HTMLDivElement>): void => {
    setOver(false);
    if (!event.dataTransfer.types.includes(SONG_DRAG_MIME)) return;
    event.preventDefault();
    const song = readSongDragData(event.dataTransfer.getData(SONG_DRAG_MIME));
    if (song.ok && !full) onSong(song.value.songId);
  };
  return (
    <div
      className={styles.folderDrop}
      data-drag-over={over || undefined}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(SONG_DRAG_MIME)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = full ? 'none' : 'copy';
        setOver(!full);
      }}
      onDragLeave={event => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setOver(false);
        }
      }}
      onDrop={onDrop}
    >
      {children}
    </div>
  );
}

export function LibraryFolderRow({
  folder,
  expanded,
}: {
  readonly folder: DraftFolder;
  readonly expanded: boolean;
}): JSX.Element {
  return (
    <ListRow
      value={folder.id}
      icon={expanded ? 'folderopen' : 'folder'}
      title={folder.name}
      accessibleName={`${folder.name} (${expanded ? '펼쳐짐' : '접힘'})`}
      className={styles.folderRow}
      reason={folderCapacityReason(folder)}
      end={<Icon name={expanded ? 'down' : 'right'} size={12} />}
    />
  );
}

function folderCapacityReason(folder: DraftFolder): string | undefined {
  return draftFolderFull(folder)
    ? '더 이상 곡을 추가할 수 없습니다.'
    : undefined;
}

export function LibraryCollections({
  folders,
  selected,
  onSelect,
  onDrop,
  onMenu,
}: {
  readonly folders: readonly DraftFolder[];
  readonly selected: string | undefined;
  readonly onSelect: (id: string | undefined) => void;
  readonly onDrop: (id: string, songId: SongId) => void;
  readonly onMenu: (event: ContextMenuEvent) => void;
}): JSX.Element {
  return (
    <div
      className={styles.collections}
      onContextMenu={onMenu}
      onKeyDown={event => {
        if (takeMenuKey(event)) onMenu(event);
      }}
    >
      <ListBox
        label="곡 모음"
        selected={selected ?? ALL_SONGS}
        onSelect={id => onSelect(id === ALL_SONGS ? undefined : id)}
      >
        <ListRow
          value={ALL_SONGS}
          icon="song"
          title="모든 곡"
          className={styles.collectionRow}
        />
        {folders.map(folder => (
          <LibraryFolderDrop
            key={folder.id}
            folder={folder}
            onSong={id => onDrop(folder.id, id)}
          >
            <ListRow
              value={folder.id}
              icon="folder"
              title={folder.name}
              reason={folderCapacityReason(folder)}
              className={styles.collectionRow}
            />
          </LibraryFolderDrop>
        ))}
      </ListBox>
    </div>
  );
}
