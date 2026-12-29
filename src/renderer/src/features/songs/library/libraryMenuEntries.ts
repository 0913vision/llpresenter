import {backupAction} from '@renderer/platform/backupAction';
import {fixedKeyText} from '@renderer/ui/keys/fixedKeys';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {menuSeparator} from '@renderer/ui/menus/menuRows';

/**
 * Why a song can't be copied, renamed or deleted now, for its menu rows and
 * for Ctrl D: a file of a newer version (in any tab), not in this tab, or
 * another job running.
 */
export function songChangeReason(
  song: Pick<LibrarySong, 'access'>,
  busy: boolean,
): string | undefined {
  if (song.access === 'readOnly') return NEWER_FILE_REASON;
  return busy ? '작업 중' : undefined;
}

/**
 * The context menu of a song in the library: add to the 예배 순서, edit, copy,
 * rename, delete and show in the file explorer.
 */
export function libraryMenuEntries({
  song,
  appendDisabledReason,
  busy,
  open,
  append,
  duplicate,
  remove,
  rename,
  reveal,
  backup,
  backupReason,
  exportBundle,
}: {
  readonly song: LibrarySong;
  readonly appendDisabledReason: string | undefined;
  readonly busy: boolean;
  readonly open: () => void;
  readonly append: () => void;
  readonly duplicate: () => void;
  readonly remove: () => void;
  readonly rename: () => void;
  readonly backup: () => void;
  readonly backupReason?: string | undefined;
  readonly reveal: () => void;
  readonly exportBundle?: () => void;
}): readonly MenuEntry[] {
  return [
    {
      kind: 'item',
      id: 'add-to',
      contextGroup: 'library',
      label: '예배 순서에 추가',
      ...menuAvailability(
        appendDisabledReason ?? (busy ? '작업 중' : undefined),
      ),
      onSelect: append,
    },
    menuSeparator('edit-separator'),
    {
      kind: 'item',
      id: 'lyrics',
      meta: fixedKeyText('openRow'),
      contextGroup: 'default',
      label: song.score ? '악보 편집' : windowCommandLabels.editSong,
      ...menuAvailability(busy ? '작업 중' : undefined),
      onSelect: open,
    },
    menuSeparator('clipboard-separator'),
    {
      kind: 'item',
      id: 'duplicate',
      command: 'edit.duplicate',
      contextGroup: 'clipboard',
      label: '복제',
      icon: 'duplicate',
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: duplicate,
    },
    {
      kind: 'item',
      id: 'rename',
      meta: fixedKeyText('renameRow'),
      label: '이름 바꾸기',
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: rename,
    },
    {
      kind: 'item',
      id: 'delete',
      command: 'edit.delete',
      contextGroup: 'delete',
      label: '삭제',
      danger: true,
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: remove,
    },
    menuSeparator('reveal-separator'),
    {
      kind: 'item',
      id: 'backup',
      contextGroup: 'library',
      ...backupAction,
      ...menuAvailability(busy ? '작업 중' : backupReason),
      onSelect: backup,
    },
    {
      kind: 'item',
      id: 'reveal',
      contextGroup: 'library',
      label: '파일 위치 열기',
      onSelect: reveal,
    },
    {
      kind: 'item',
      id: 'export-bundle',
      label: '내보내기…',
      onSelect: exportBundle,
      ...menuAvailability(
        exportBundle
          ? undefined
          : '이 창에서는 묶음 내보내기를 사용할 수 없습니다.',
      ),
    },
  ];
}
