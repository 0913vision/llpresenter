import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import type {LibrarySong} from '@core/schema/services/contentDocuments';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {laterRow, menuSeparator} from '@renderer/ui/menus/menuRows';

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
  attachScore,
  append,
  duplicate,
  remove,
  rename,
  reveal,
}: {
  readonly song: LibrarySong;
  readonly appendDisabledReason: string | undefined;
  readonly busy: boolean;
  readonly open: () => void;
  readonly attachScore?: (() => void) | undefined;
  readonly append: () => void;
  readonly duplicate: () => void;
  readonly remove: () => void;
  readonly rename: () => void;
  readonly reveal: () => void;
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
    laterRow('destination', '출력할 화면', {submenu: true}),
    menuSeparator('edit-separator'),
    {
      kind: 'item',
      id: 'lyrics',
      contextGroup: 'default',
      label: windowCommandLabels.editSong,
      ...menuAvailability(busy ? '작업 중' : undefined),
      onSelect: open,
    },
    ...(attachScore === undefined
      ? []
      : [
          {
            kind: 'item' as const,
            id: 'attach-score',
            label: '악보 붙이기…',
            ...menuAvailability(songChangeReason(song, busy)),
            onSelect: attachScore,
          },
        ]),
    menuSeparator('clipboard-separator'),
    laterRow('copy', '복사', {icon: 'copy'}),
    laterRow('paste', '붙여넣기', {icon: 'paste'}),
    {
      kind: 'item',
      id: 'duplicate',
      contextGroup: 'clipboard',
      label: '복제',
      icon: 'duplicate',
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: duplicate,
    },
    {
      kind: 'item',
      id: 'rename',
      label: '이름 바꾸기',
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: rename,
    },
    {
      kind: 'item',
      id: 'delete',
      contextGroup: 'delete',
      label: '삭제',
      danger: true,
      ...menuAvailability(songChangeReason(song, busy)),
      onSelect: remove,
    },
    menuSeparator('export-separator'),
    {
      kind: 'item',
      id: 'reveal',
      contextGroup: 'library',
      label: '탐색기에서 보기',
      onSelect: reveal,
    },
    laterRow('export-bundle', '묶음으로 내보내기…'),
    laterRow('export-images', '이미지로 내보내기…'),
  ];
}
