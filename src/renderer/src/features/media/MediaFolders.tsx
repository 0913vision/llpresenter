import {
  useLayoutEffect,
  useMemo,
  useState,
  useRef,
  type DragEvent,
  type JSX,
} from 'react';
import {ListRow} from '@renderer/ui/lists/ListRow';
import {IconButton} from '@renderer/ui/buttons/IconButton';
import {Menu} from '@renderer/ui/menus/Menu';
import {
  contextMenuAnchor,
  takeMenuKey,
  type ContextMenuEvent,
} from '@renderer/ui/menus/contextMenu';
import {
  menuAvailability,
  type MenuEntry,
  type MenuAnchor,
} from '@renderer/ui/menus/menuModel';
import {
  reservedFolder,
  MEDIA_DEPTH,
  validMediaName,
  mediaParent,
} from '@core/schema/media/mediaPath';
import {useMenuHandoff} from '@renderer/ui/menus/useMenuHandoff';
import {hasMediaDrag, readMediaSelection} from './mediaDrag';
import {useMediaView} from './MediaViewProvider';
import {folderRows} from './folderRows';
import styles from './MediaListPanels.module.css';

export function MediaFolders({
  plus,
  closePlus,
  createPlaylist,
}: {
  plus: MenuAnchor | null;
  closePlus: () => void;
  createPlaylist: () => void;
}): JSX.Element {
  const {
    view,
    expanded,
    toggleFolder,
    choose,
    library,
    folderFocus,
    finishFolderRename,
    changeFolder,
  } = useMediaView();
  const [menu, setMenu] = useState<{path: string; anchor: MenuAnchor} | null>(
    null,
  );
  const rows = useMemo(
    () => folderRows(view.document, expanded),
    [view.document, expanded],
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const editable = view.document?.access === 'editable';
  const occupied = new Set(view.document?.occupied);
  for (const item of view.document?.value.items ?? []) {
    occupied.add(mediaParent(item.file));
  }
  for (const folder of view.document?.folders ?? []) {
    occupied.add(mediaParent(folder));
  }
  const emptyReason = '비어 있는 폴더만 삭제할 수 있습니다.';
  const canChange = (path: string) => editable && !reservedFolder(path);
  const canCreate = (path: string) =>
    canChange(path) && (!path || path.split('/').length < MEDIA_DEPTH);
  const remove = (path: string) => {
    if (!canChange(path) || occupied.has(path)) return;
    const index = rows.findIndex(row => row.path === path);
    changeFolder(
      {kind: 'delete', folder: path},
      rows[index + 1]?.path ?? rows[index - 1]?.path ?? '',
    ).catch((error: unknown) =>
      console.error('Changing media folders failed', error),
    );
  };
  const renameAfterMenu = useMenuHandoff(menu !== null, setRenaming);
  const createAfterMenu = useMenuHandoff(
    menu !== null || plus !== null,
    (parent: string) => {
      changeFolder({kind: 'create', parent}).catch((error: unknown) =>
        console.error('Changing media folders failed', error),
      );
    },
  );
  const deleteAfterMenu = useMenuHandoff(menu !== null, remove);
  const playlistAfterMenu = useMenuHandoff(plus !== null, () =>
    createPlaylist(),
  );
  useLayoutEffect(() => {
    if (!folderFocus) return;
    const value = folderFocus.path ? `folder:${folderFocus.path}` : 'all';
    const row = [
      ...(root.current?.querySelectorAll<HTMLElement>('[data-value]') ?? []),
    ].find(item => item.dataset['value'] === value);
    if (!folderFocus.rename) row?.focus();
  }, [folderFocus]);
  const target = (path: string) => ({
    'data-drop-target': drop === path ? '' : undefined,
    onDragOver: (event: DragEvent) => {
      if (!canChange(path) || !hasMediaDrag(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDrop(path);
    },
    onDragLeave: () => setDrop(null),
    onDrop: (event: DragEvent) => {
      setDrop(null);
      if (!canChange(path) || !hasMediaDrag(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      const ids = readMediaSelection(event.dataTransfer);
      if (ids.length) {
        changeFolder({kind: 'move', folder: path, ids}).catch(
          (error: unknown) =>
            console.error('Changing media folders failed', error),
        );
      }
    },
  });
  const open = (event: ContextMenuEvent, path: string): void => {
    if ('clientX' in event) {
      event.preventDefault();
      event.stopPropagation();
    } else if (!takeMenuKey(event)) return;
    choose(path ? {kind: 'folder', id: path} : {kind: 'all'});
    setMenu({path, anchor: contextMenuAnchor(event)});
  };
  const newFolder = (path: string): MenuEntry => ({
    kind: 'item',
    id: 'new-folder',
    label: '새 폴더',
    icon: 'folder',
    ...menuAvailability(
      canCreate(path) ? undefined : '이 폴더에는 새 폴더를 만들 수 없습니다.',
    ),
    onSelect: () => createAfterMenu(path),
  });
  const entries = (path: string): MenuEntry[] => {
    if (!path) return [newFolder('')];
    const reveal: MenuEntry = {
      kind: 'item',
      id: 'reveal',
      label: '파일 위치 열기',
      icon: 'folderopen',
      onSelect: () => library.revealFolder(path),
    };
    if (reservedFolder(path)) return [reveal];
    const reason = editable ? undefined : '편집할 수 없습니다.';
    return [
      newFolder(path),
      {
        kind: 'item',
        id: 'rename',
        label: '이름 바꾸기',
        icon: 'edit',
        ...menuAvailability(reason),
        onSelect: () => renameAfterMenu(path),
      },
      reveal,
      {
        kind: 'item',
        id: 'delete',
        label: '삭제',
        icon: 'trash',
        danger: true,
        ...menuAvailability(occupied.has(path) ? emptyReason : reason),
        onSelect: () => deleteAfterMenu(path),
      },
    ];
  };
  return (
    <div
      ref={root}
      className={styles.library}
      onContextMenu={event => open(event, '')}
    >
      <div {...target('')} onKeyDown={event => open(event, '')}>
        <ListRow
          value="all"
          title="모든 미디어"
          icon="grid"
          meta={String(
            view.document?.value.items.filter(item => !item.internal).length ??
              0,
          )}
        />
      </div>
      {rows.map(({path, name, depth, count, hasChildren}) => {
        const shown = expanded.has(path);
        return (
          <div
            key={path}
            {...target(path)}
            className={styles.folder}
            style={{paddingInlineStart: `calc(var(--space-24) * ${depth})`}}
            onContextMenu={event => open(event, path)}
            onKeyDownCapture={event => {
              if (
                !canChange(path) ||
                event.target instanceof HTMLInputElement ||
                event.target instanceof HTMLButtonElement ||
                event.ctrlKey ||
                event.altKey ||
                event.metaKey
              ) {
                return;
              }
              if (event.key === 'F2' || event.key === 'Enter') {
                event.preventDefault();
                event.stopPropagation();
                setRenaming(path);
              } else if (event.key === 'Delete') {
                event.preventDefault();
                event.stopPropagation();
                remove(path);
              }
            }}
            onKeyDown={event => open(event, path)}
          >
            <ListRow
              value={`folder:${path}`}
              title={name}
              rename={
                renaming === path ||
                (folderFocus?.rename && folderFocus.path === path)
                  ? {
                      maxLength: 255,
                      preserveWhitespace: true,
                      validate: next => {
                        const parent = mediaParent(path);
                        const destination = parent
                          ? parent.concat('/', next)
                          : next;
                        if (
                          !validMediaName(next) ||
                          reservedFolder(destination)
                        ) {
                          return '사용할 수 없는 폴더 이름입니다.';
                        }
                        if (
                          view.document?.folders?.some(
                            folder =>
                              folder !== path &&
                              folder.toLowerCase() ===
                                destination.toLowerCase(),
                          )
                        ) {
                          return '같은 이름이 이미 있습니다. 다른 이름을 입력하십시오.';
                        }
                        return undefined;
                      },
                      onCommit: next =>
                        next === name
                          ? true
                          : changeFolder({
                              kind: 'rename',
                              folder: path,
                              name: next,
                            }),
                      onClose: () => {
                        setRenaming(null);
                        finishFolderRename();
                      },
                    }
                  : undefined
              }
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
          entries={entries(menu.path)}
        />
      )}
      {plus && (
        <Menu
          label="미디어 추가"
          anchor={plus}
          onClose={closePlus}
          entries={[
            newFolder(''),
            {
              kind: 'item',
              id: 'playlist',
              label: '새 재생목록',
              icon: 'plus',
              onSelect: () => playlistAfterMenu(true),
            },
          ]}
        />
      )}
    </div>
  );
}
