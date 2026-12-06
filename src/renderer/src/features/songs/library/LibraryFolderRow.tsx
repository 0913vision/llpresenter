import type {JSX} from 'react';
import type {SongId} from '@core/schema/common/ids';
import {Icon} from '@renderer/ui/Icon';
import {TextField} from '@renderer/ui/fields/TextField';
import type {RenameContract} from '@renderer/ui/fields/renameContract';
import {useRenameDraft} from '@renderer/ui/fields/useRenameDraft';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import styles from './LibraryPanel.module.css';
import {useLibraryDrop} from './useLibraryDrop';

interface FolderRowProps {
  readonly id: string;
  readonly folder: string;
  readonly expanded: boolean;
  readonly onMenu: (event: ContextMenuEvent, folder: string) => void;
  readonly onMove: (folder: string, songs: readonly SongId[]) => void;
  readonly busy: boolean;
}

/** A foldable folder heading and its song drop target. */
export function LibraryFolderRow({
  id,
  folder,
  expanded,
  onMenu,
  onMove,
  busy,
}: FolderRowProps): JSX.Element {
  const drop = useLibraryDrop({
    enabled: !busy,
    move: songs => onMove(folder, songs),
  });
  return (
    <div
      className={styles.folderDrop}
      data-library-non-root
      data-drag-over={drop.over || undefined}
      {...drop.props}
      onContextMenu={event => onMenu(event, folder)}
      onKeyDown={event => {
        if (takeMenuKey(event)) onMenu(event, folder);
      }}
    >
      <ListRow
        value={id}
        icon={expanded ? 'folderopen' : 'folder'}
        title={folder}
        accessibleName={`${folder} (${expanded ? '펼쳐짐' : '접힘'})`}
        className={styles.folderRow}
      />
      <Icon
        name={expanded ? 'down' : 'right'}
        size={12}
        className={styles.folderChevron}
      />
    </div>
  );
}

/** The same inline name editing behavior as a list row, preserving disk spelling. */
export function LibraryFolderName({
  name,
  rename,
}: {
  readonly name: string;
  readonly rename: RenameContract;
}): JSX.Element {
  const draft = useRenameDraft(name, rename);
  return (
    <div className={styles.folderName} data-library-non-root>
      <Icon name="folder" size={16} />
      <TextField
        {...draft.field}
        aria-label="폴더 이름"
        autoFocus
        block
        reasonBubble
        size="sm"
        onFocus={event => event.currentTarget.select()}
      />
    </div>
  );
}
