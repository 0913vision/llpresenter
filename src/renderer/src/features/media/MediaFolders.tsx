import {useMemo, useState, type JSX} from 'react';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import {
  contextMenuAnchor,
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import type {MenuAnchor} from '@renderer/ui/menus/menuModel';
import {useMediaView} from './MediaViewProvider';
import {folderRows} from './folderRows';
import styles from './MediaListPanels.module.css';

export function MediaFolders(): JSX.Element {
  const {view, expanded, toggleFolder, choose, library} = useMediaView();
  const [menu, setMenu] = useState<{path: string; anchor: MenuAnchor} | null>(
    null,
  );
  const rows = useMemo(
    () => folderRows(view.document, expanded),
    [view.document, expanded],
  );
  const open = (event: ContextMenuEvent, path: string): void => {
    if ('clientX' in event) {
      event.preventDefault();
      event.stopPropagation();
    } else if (!takeMenuKey(event)) return;
    choose({kind: 'folder', id: path});
    setMenu({path, anchor: contextMenuAnchor(event)});
  };
  return (
    <>
      {rows.map(({path, name, depth, count, hasChildren}) => {
        const shown = expanded.has(path);
        return (
          <div
            key={path}
            className={styles.folder}
            style={{paddingInlineStart: `calc(var(--space-24) * ${depth})`}}
            onContextMenu={event => open(event, path)}
            onKeyDown={event => open(event, path)}
          >
            <ListRow
              value={`folder:${path}`}
              title={name}
              icon={shown ? 'folderopen' : 'folder'}
              meta={String(count)}
              className={styles.folderRow}
            />
            {hasChildren ? (
              <IconButton
                className={styles.disclosure}
                icon={shown ? 'down' : 'right'}
                label={`${name} ${shown ? '접기' : '펼치기'}`}
                aria-expanded={shown}
                size="sm"
                onClick={() => toggleFolder(path)}
              />
            ) : null}
          </div>
        );
      })}
      {menu === null ? null : (
        <Menu
          context
          label="폴더 메뉴"
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          entries={[
            {
              kind: 'item',
              id: 'reveal',
              label: '파일 위치 열기',
              onSelect: () => library.revealFolder(menu.path),
            },
          ]}
        />
      )}
    </>
  );
}
