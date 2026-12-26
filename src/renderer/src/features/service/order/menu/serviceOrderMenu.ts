import {isNamed} from '../orderRows';
import {
  mediaThemeRow,
  type MediaThemeChoice,
} from '@renderer/ui/menus/mediaThemeRow';
import {
  mediaEndRow,
  NO_PLAYBACK_REASON,
  type MediaEnd,
} from '@renderer/ui/menus/mediaEndRow';
import {NOT_IN_THIS_WINDOW} from '@renderer/platform/problemReasons';
import {
  ORDER_LOCKED_REASON,
  orderEditReason,
} from '@renderer/session/service/orderReasons';
import {ORDER_FULL_REASON} from '@renderer/session/service/serviceOrderEdits';
import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import {
  menuAvailability,
  type MenuEntry,
  type MenuItem,
} from '@renderer/ui/menus/menuModel';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {selectionLabel} from '@renderer/ui/lists/drag/selectionDrag';
import type {ListWorkspace} from '@renderer/ui/lists/workspace';
import type {ServiceRow} from '@core/presentation';
import {fixedKeyText} from '@renderer/ui/keys/fixedKeys';
import {SONG_NOT_FOUND} from '@renderer/features/songs/library/readLibrarySong';
import {EMPTY_CLIPBOARD} from '../edits/useServiceItemClipboard';

/** What the 예배 순서 item menu can ask the list to do. */
export interface ServiceOrderMenuInput {
  readonly row: ServiceRow;
  readonly exportBundle?: (() => void) | undefined;
  readonly editable: boolean;
  readonly mediaEnd?:
    | {
        readonly kind: 'video' | 'image' | 'audio';
        readonly editable?: boolean;
        readonly current: MediaEnd;
        readonly change: (end: MediaEnd) => void;
      }
    | undefined;
  readonly mediaStart?:
    | {
        readonly kind: 'video' | 'image';
        readonly editable: boolean;
        readonly autoplay: boolean;
        readonly change: (autoplay: boolean) => void;
      }
    | undefined;
  readonly mediaTheme?: MediaThemeChoice | undefined;
  /** Opens the item in 준비; undefined outside 진행. */
  readonly openInPrep: (() => void) | undefined;
  readonly rename: () => void;
  readonly duplicate: () => void;
  readonly moveUp?: (() => void) | undefined;
  readonly moveDown?: (() => void) | undefined;
  readonly moveUpReason?: string | undefined;
  readonly moveDownReason?: string | undefined;
  readonly clipboard?: {
    readonly cut: () => void;
    readonly copy: () => void;
    readonly paste: () => void;
    readonly copyReason: string | undefined;
    readonly pasteReason: string | undefined;
  };
  /** Whether the 예배 순서 is at its item limit, which stops a copy. */
  readonly full?: boolean;
  readonly remove: () => void;
  /** A live item inside a chosen section also prevents cutting it. */
  readonly cutReason?: string | undefined;
  /** Why 삭제 can't run, such as an item on the screens. */
  readonly removeReason?: string | undefined;
  /** 곡 편집 of the 준비 menu; undefined outside 준비. */
  readonly editSong?:
    | {
        readonly editSong: (() => void) | undefined;
      }
    | undefined;
  readonly song?: {
    readonly save: () => void;
    readonly reload: () => void;
    readonly locked: boolean;
    readonly reason: string | undefined;
    readonly busyLabel?: string | undefined;
    readonly showInLibrary: (() => void) | undefined;
  };
}

/** Why a library command of a song item can't run. */
function songReason(song: ServiceOrderMenuInput['song']): string | undefined {
  return (
    song?.reason ?? (song?.locked === true ? ORDER_LOCKED_REASON : undefined)
  );
}

function songEditRows({
  editSong,
  song,
}: ServiceOrderMenuInput): readonly MenuEntry[] {
  if (editSong === undefined) return [];
  return [
    menuSeparator('song-edit-separator'),
    {
      kind: 'item',
      id: 'edit-song',
      meta: fixedKeyText('openRow'),
      contextGroup: 'default',
      label: windowCommandLabels.editSong,
      ...menuAvailability(
        song?.reason ??
          (editSong.editSong === undefined ? SONG_NOT_FOUND : undefined),
      ),
      onSelect: editSong.editSong,
    },
  ];
}

function openRows(input: ServiceOrderMenuInput): readonly MenuEntry[] {
  const {row, openInPrep} = input;
  if (row.kind === 'header') return [];
  if (row.kind === 'song') {
    return [
      {
        kind: 'item',
        id: 'save-to-library',
        busyLabel: input.song?.busyLabel,
        contextGroup: 'library',
        label: '라이브러리에 저장…',
        ...menuAvailability(songReason(input.song)),
        onSelect: input.song?.save,
      },
      {
        kind: 'item',
        id: 'reload-from-library',
        contextGroup: 'library',
        label: '라이브러리에서 다시 불러오기',
        ...menuAvailability(songReason(input.song)),
        onSelect: input.song?.reload,
      },
      ...songEditRows(input),
      ...(openInPrep === undefined
        ? []
        : [
            menuSeparator('edit-separator'),
            {
              kind: 'item',
              id: 'prep',
              contextGroup: 'default',
              label: windowCommandLabels.editSong,
              onSelect: openInPrep,
            } as const,
          ]),
    ];
  }
  return openInPrep === undefined
    ? []
    : [
        {
          kind: 'item',
          id: 'prep',
          contextGroup: 'default',
          label: '준비에서 열기',
          onSelect: openInPrep,
        },
      ];
}

function renameRow(input: ServiceOrderMenuInput): readonly MenuItem[] {
  return input.row.kind === 'header' || isNamed(input.row)
    ? [
        {
          kind: 'item',
          id: 'rename',
          meta: fixedKeyText('renameRow'),
          label: '이름 바꾸기',
          ...menuAvailability(orderEditReason(input.editable)),
          onSelect: input.rename,
        },
      ]
    : [];
}

function libraryRows(input: ServiceOrderMenuInput): readonly MenuEntry[] {
  if (input.row.kind !== 'song') return [];
  return [
    menuSeparator('library-separator'),
    {
      kind: 'item',
      id: 'show-in-library',
      contextGroup: 'library',
      label: '라이브러리에서 보기',
      command: 'service.revealLibrary',
      ...menuAvailability(
        input.song?.reason ??
          (input.song?.showInLibrary === undefined
            ? NOT_IN_THIS_WINDOW
            : undefined),
      ),
      onSelect: input.song?.showInLibrary,
    },
    {
      kind: 'item',
      id: 'export-bundle',
      label: '내보내기…',
      onSelect: input.exportBundle,
      ...menuAvailability(input.exportBundle ? undefined : NOT_IN_THIS_WINDOW),
    },
  ];
}

function mediaStartRow(
  start: NonNullable<ServiceOrderMenuInput['mediaStart']>,
): MenuItem {
  return {
    kind: 'item',
    id: 'media-start',
    label: '누르면',
    ...menuAvailability(
      start.kind === 'image'
        ? NO_PLAYBACK_REASON
        : orderEditReason(start.editable),
    ),
    submenu: [true, false].map(autoplay => ({
      kind: 'item',
      id: autoplay ? 'media-start-play' : 'media-start-wait',
      label: autoplay ? '바로 재생' : '멈춘 채 대기',
      check: 'radio',
      checked: start.autoplay === autoplay,
      onSelect: () => start.change(autoplay),
    })),
  };
}

/** Commands for one 예배 순서 row, grouped by the shared context-menu order. */
export function serviceOrderMenuEntries(
  input: ServiceOrderMenuInput,
): readonly MenuEntry[] {
  const open = openRows(input);
  return [
    ...open,
    ...(input.row.kind !== 'media' ||
    input.mediaEnd === undefined ||
    input.mediaEnd.kind === 'audio'
      ? []
      : [
          mediaEndRow(
            input.mediaEnd.current,
            input.mediaEnd.change,
            input.mediaEnd.kind === 'image'
              ? NO_PLAYBACK_REASON
              : orderEditReason(input.mediaEnd.editable ?? input.editable),
          ),
        ]),
    ...(input.row.kind === 'media' && input.mediaStart !== undefined
      ? [mediaStartRow(input.mediaStart)]
      : []),
    ...(input.row.kind === 'media' &&
    input.mediaEnd !== undefined &&
    input.mediaEnd.kind !== 'audio' &&
    input.mediaTheme !== undefined
      ? [mediaThemeRow(input.mediaTheme)]
      : []),
    ...(open.length > 0 ? [menuSeparator('clipboard-separator')] : []),
    {
      kind: 'item',
      id: 'cut',
      contextGroup: 'clipboard',
      label: '잘라내기',
      meta: fixedKeyText('cut'),
      ...menuAvailability(
        orderEditReason(
          input.editable,
          input.cutReason ?? input.removeReason,
        ) ??
          input.clipboard?.copyReason ??
          (input.clipboard === undefined
            ? '선택한 항목이 없습니다.'
            : undefined),
      ),
      onSelect: input.clipboard?.cut,
    },
    {
      kind: 'item',
      id: 'copy',
      contextGroup: 'clipboard',
      label: '복사',
      meta: fixedKeyText('copy'),
      ...menuAvailability(
        input.clipboard?.copyReason ??
          (input.clipboard === undefined
            ? '선택한 항목이 없습니다.'
            : undefined),
      ),
      onSelect: input.clipboard?.copy,
    },
    {
      kind: 'item',
      id: 'paste',
      contextGroup: 'clipboard',
      label: '붙여넣기',
      meta: fixedKeyText('paste'),
      ...menuAvailability(
        input.clipboard?.pasteReason ??
          (input.clipboard === undefined ? EMPTY_CLIPBOARD : undefined),
      ),
      onSelect: input.clipboard?.paste,
    },
    {
      kind: 'item',
      id: 'duplicate',
      contextGroup: 'clipboard',
      label: '복제',
      command: 'edit.duplicate',
      ...menuAvailability(
        orderEditReason(
          input.editable,
          input.full ? ORDER_FULL_REASON : undefined,
        ),
      ),
      onSelect: input.duplicate,
    },
    ...(input.row.kind === 'header'
      ? []
      : [
          {
            kind: 'item' as const,
            id: 'move-up',
            contextGroup: 'clipboard' as const,
            label: '위로 옮기기',
            command: 'list.moveUp',
            ...menuAvailability(
              orderEditReason(
                input.editable && input.moveUp !== undefined,
                input.moveUpReason,
              ),
            ),
            onSelect: input.moveUp,
          },
          {
            kind: 'item' as const,
            id: 'move-down',
            contextGroup: 'clipboard' as const,
            label: '아래로 옮기기',
            command: 'list.moveDown',
            ...menuAvailability(
              orderEditReason(
                input.editable && input.moveDown !== undefined,
                input.moveDownReason,
              ),
            ),
            onSelect: input.moveDown,
          },
        ]),
    ...renameRow(input),
    {
      kind: 'item',
      id: 'delete',
      contextGroup: 'delete',
      command: 'edit.delete',
      label: '삭제',
      danger: true,
      ...menuAvailability(orderEditReason(input.editable, input.removeReason)),
      onSelect: input.remove,
    },
    ...libraryRows(input),
  ];
}

/** The commands that act on every chosen row at once. */
const FOR_MANY_ROWS: ReadonlySet<string> = new Set([
  'end',
  'media-start',
  'media-theme',
  'cut',
  'copy',
  'paste',
  'duplicate',
  'move-up',
  'move-down',
  'delete',
]);
const MOVES: ReadonlySet<string> = new Set(['move-up', 'move-down']);

/**
 * Fits the item menu to where it opens and to the chosen rows: 진행 has no
 * moves, several rows keep only the commands for all of them, and cut, copy,
 * duplicate and delete name how many rows they take.
 */
export function fitOrderMenu(
  entries: readonly MenuEntry[],
  {
    workspace,
    count,
    copies,
  }: {
    readonly workspace: ListWorkspace;
    /** The chosen rows. */
    readonly count: number;
    /** The rows a duplicate makes: the chosen items, 구역 with their items. */
    readonly copies: number;
  },
): readonly MenuEntry[] {
  return entries
    .filter(
      entry =>
        (workspace === 'prep' ||
          entry.kind !== 'item' ||
          !MOVES.has(entry.id)) &&
        (count === 1 || (entry.kind === 'item' && FOR_MANY_ROWS.has(entry.id))),
    )
    .map(entry =>
      entry.kind !== 'item' ||
      !['cut', 'copy', 'duplicate', 'delete'].includes(entry.id)
        ? entry
        : {
            ...entry,
            label: selectionLabel(
              entry.label,
              entry.id === 'delete' ? count : copies,
            ),
          },
    );
}
