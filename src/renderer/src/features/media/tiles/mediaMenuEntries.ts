import {reservedFolder} from '@core/schema/media/mediaPath';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import type {MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {mediaEndRow, NO_PLAYBACK_REASON} from '@renderer/ui/menus/mediaEndRow';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {
  choicePairs,
  PICTURE_FIT_OPTIONS,
} from '@renderer/ui/choices/mediaChoices';
import type {MediaEntry} from '../mediaEntries';
import {mediaAddAvailability} from '@renderer/platform/mediaAddAvailability';
import {shownProps, type MediaProps} from '../properties/mediaProps';

/**
 * What the menu of a media tile can do, and which of its rows apply to this
 * tile.
 */
export interface MediaTileActions {
  readonly folders?: readonly string[];
  readonly move?: (folder: string) => void;
  readonly output?: () => void;
  readonly missing: boolean;
  readonly editable: boolean;
  readonly inPlaylist: boolean;
  readonly audioPlaylist: boolean;
  readonly addSelection?: boolean;
  readonly selectionMissing?: boolean;
  readonly addToService?: ((id: MediaId) => void) | undefined;
  readonly addReason?: string | undefined;
  readonly properties: (id: MediaId) => void;
  readonly cancel: (id: MediaId) => void;
  readonly relink: (id: MediaId) => void;
  readonly leave: (id: MediaId) => void;
  readonly duplicate: (id: MediaId) => void;
  readonly remove: (item: MediaItem) => void;
  readonly reveal: (id: MediaId) => void;
  readonly rename: (item: MediaItem) => void;
  /** Changes playback properties, the edit 미디어 속성 makes. */
  readonly setProps: (id: MediaId, change: MediaProps) => void;
}

function propertiesRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return {
    kind: 'item',
    id: 'properties',
    label: '속성',
    onSelect: () => actions.properties(item.id),
  };
}

function duplicateRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return {
    kind: 'item',
    id: 'duplicate',
    contextGroup: 'clipboard',
    label: '복제',
    ...menuAvailability(actions.editable ? undefined : NEWER_FILE_REASON),
    onSelect: () => actions.duplicate(item.id),
  };
}

function deleteRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return {
    kind: 'item',
    id: 'delete',
    contextGroup: 'delete',
    label: '삭제',
    danger: true,
    ...menuAvailability(actions.editable ? undefined : NEWER_FILE_REASON),
    onSelect: () => actions.remove(item),
  };
}

function revealRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return {
    kind: 'item',
    id: 'reveal',
    contextGroup: 'library',
    label: '파일 위치 열기',
    onSelect: () => actions.reveal(item.id),
  };
}

function renameRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return {
    kind: 'item',
    id: 'rename',
    label: '이름 바꾸기…',
    ...menuAvailability(actions.editable ? undefined : NEWER_FILE_REASON),
    onSelect: () => actions.rename(item),
  };
}

/** A submenu of one choice out of several, checked on the current one. */
function choiceRow<T extends string>(
  item: MediaItem,
  actions: MediaTileActions,
  row: {
    readonly id: string;
    readonly label: string;
    readonly current: T;
    readonly choices: ReadonlyArray<readonly [T, string]>;
    readonly change: (value: T) => MediaProps;
    readonly reason?: string | undefined;
  },
): MenuEntry {
  return {
    kind: 'item',
    id: row.id,
    label: row.label,
    ...menuAvailability(
      row.reason ?? (actions.editable ? undefined : NEWER_FILE_REASON),
    ),
    submenu: row.choices.map(([value, label]) => ({
      kind: 'item',
      id: `${row.id}-${value}`,
      label,
      check: 'radio',
      checked: row.current === value,
      onSelect: () => actions.setProps(item.id, row.change(value)),
    })),
  };
}

function fitRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return choiceRow(item, actions, {
    id: 'scaling',
    label: '맞춤',
    current: shownProps(item).fit,
    choices: choicePairs(PICTURE_FIT_OPTIONS),
    change: fit => ({fit}),
  });
}

/** Selects the stored end behavior. */
function endRow(item: MediaItem, actions: MediaTileActions): MenuEntry {
  return mediaEndRow(
    shownProps(item).end,
    end => actions.setProps(item.id, {end}),
    item.kind === 'image'
      ? NO_PLAYBACK_REASON
      : actions.editable
        ? undefined
        : NEWER_FILE_REASON,
  );
}

function audioRows(
  item: MediaItem,
  actions: MediaTileActions,
): readonly MenuEntry[] {
  return [
    revealRow(item, actions),
    menuSeparator('properties-separator'),
    propertiesRow(item, actions),
    duplicateRow(item, actions),
    renameRow(item, actions),
    menuSeparator('delete-separator'),
    deleteRow(item, actions),
  ];
}

function mediaRows(
  item: MediaItem,
  actions: MediaTileActions,
): readonly MenuEntry[] {
  return [
    propertiesRow(item, actions),
    menuSeparator('behavior-separator'),
    fitRow(item, actions),
    endRow(item, actions),
    menuSeparator('clipboard-separator'),
    duplicateRow(item, actions),
    renameRow(item, actions),
    ...(actions.inPlaylist
      ? [
          {
            kind: 'item' as const,
            id: 'leave',
            contextGroup: 'delete' as const,
            label: '재생목록에서 빼기',
            ...menuAvailability(
              actions.editable ? undefined : NEWER_FILE_REASON,
            ),
            onSelect: () => actions.leave(item.id),
          },
        ]
      : []),
    deleteRow(item, actions),
    menuSeparator('export-separator'),
    // NOTE(0913vision): Service insertion commands share this library/export group.
    revealRow(item, actions),
  ];
}

/**
 * The context menu of a media tile or of a file still being imported, built
 * from `actions`.
 */
export function mediaTileMenuEntries(
  entry: MediaEntry,
  actions: MediaTileActions,
): readonly MenuEntry[] {
  const copying =
    entry.kind === 'copy'
      ? entry.job.mediaId
      : entry.copying === undefined
        ? null
        : entry.item.id;
  if (copying !== null) {
    return [
      {
        kind: 'item',
        id: 'cancel',
        label: '복사 멈추기',
        onSelect: () => actions.cancel(copying),
      },
    ];
  }
  if (entry.kind !== 'media') return [];
  const {item} = entry;
  return [
    ...(actions.output === undefined || item.kind === 'audio' || actions.missing
      ? []
      : [
          {
            kind: 'item' as const,
            id: 'output',
            contextGroup: 'default' as const,
            label: '출력',
            onSelect: actions.output,
          },
        ]),
    ...((item.kind !== 'audio' || actions.addSelection) &&
    actions.addToService !== undefined
      ? [
          {
            kind: 'item' as const,
            id: 'add-to',
            contextGroup: 'library' as const,
            label: '예배 순서에 추가',
            ...mediaAddAvailability(
              actions.selectionMissing ?? actions.missing,
              actions.addReason,
            ),
            onSelect: () => actions.addToService?.(item.id),
          },
        ]
      : []),
    ...(actions.missing
      ? [
          {
            kind: 'item' as const,
            id: 'relink',
            label: '다시 연결…',
            onSelect: () => actions.relink(item.id),
          },
          menuSeparator('relink-separator'),
        ]
      : []),
    ...(actions.move &&
    !actions.missing &&
    !actions.inPlaylist &&
    !item.internal
      ? [
          {
            kind: 'item' as const,
            id: 'move',
            label: '폴더로 옮기기',
            ...menuAvailability(
              actions.editable ? undefined : NEWER_FILE_REASON,
            ),
            loadSubmenu: () =>
              [
                '',
                ...(actions.folders ?? []).filter(
                  path => !reservedFolder(path),
                ),
              ].map(folder => ({
                kind: 'item' as const,
                id: `move:${folder}`,
                label: folder || '모든 미디어',
                onSelect: () => actions.move?.(folder),
              })),
          },
        ]
      : []),
    ...(actions.audioPlaylist
      ? audioRows(item, actions)
      : mediaRows(item, actions)),
  ];
}
