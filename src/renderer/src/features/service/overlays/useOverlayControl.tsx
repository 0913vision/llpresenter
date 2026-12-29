import {useState, type JSX} from 'react';
import {
  createItemOverlayId,
  type ItemOverlayId,
  type MediaId,
} from '@core/schema/common/ids';
import {
  ITEM_OVERLAY_LIMITS,
  type PlacedOverlay,
} from '@core/schema/services/itemOverlays';
import {newOverlaySpan, overlayAt} from '@core/overlays';
import {editorTask} from '@renderer/platform/editorTask';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {deleteSelection} from '@renderer/ui/lists/selection/deleteSelection';
import {ItemOverlayContent} from './ItemOverlayContent';
import type {OverlayEditing} from './overlayEditing';

type Dialog =
  | {readonly kind: 'add'; readonly position: number}
  | {readonly kind: 'replace'; readonly id: ItemOverlayId};

/** The state and commands that the clips, the slide menu, and drops share. */
export interface OverlayControl {
  readonly editing: OverlayEditing;
  /** The clip the operator chose; Delete removes it. */
  readonly chosen: ItemOverlayId | null;
  readonly choose: (id: ItemOverlayId | null) => void;
  /** 오버레이 추가…, 오버레이 바꾸기…, and 오버레이 삭제 for a slide, by place from 1. */
  readonly entries: (
    position: number,
    onSlide?: boolean,
  ) => readonly MenuEntry[];
  readonly replaceContent: (id: ItemOverlayId) => void;
  readonly remove: (id: ItemOverlayId) => void;
  /** The dialog of the command in progress; render it once. */
  readonly dialog: JSX.Element | null;
}

function nameOf(editing: OverlayEditing, media: MediaId): string | undefined {
  return editing.media
    .find(item => item.id === media)
    ?.name.slice(0, ITEM_OVERLAY_LIMITS.name);
}

/**
 * Builds the control of an item's overlays from its editing: the chosen clip,
 * the menu rows for a slide, and the dialog of the command in progress.
 */
export function useOverlayControl(editing: OverlayEditing): OverlayControl {
  const [chosen, choose] = useState<ItemOverlayId | null>(null);
  const [open, setOpen] = useState<Dialog | null>(null);
  const {overlays, count, reason} = editing;

  const addReason = (position: number): string | undefined =>
    reason ??
    (overlays.length >= ITEM_OVERLAY_LIMITS.overlays
      ? `오버레이는 ${ITEM_OVERLAY_LIMITS.overlays}개까지 만들 수 있습니다.`
      : newOverlaySpan(overlays, position, count) === undefined
        ? '이 슬라이드에 오버레이가 이미 있습니다.'
        : undefined);

  const add = (
    position: number,
    content: PlacedOverlay['content'],
    name: string | undefined,
  ): Promise<boolean> => {
    const span = newOverlaySpan(overlays, position, count);
    if (span === undefined) return Promise.resolve(false);
    const overlay: PlacedOverlay = {
      id: createItemOverlayId(crypto.randomUUID()),
      name: name ?? `오버레이 ${overlays.length + 1}`,
      from: span.from,
      to: span.to,
      screens: [...editing.defaultScreens],
      content,
    };
    return editing
      .change(current => [...current, overlay])
      .then(saved => {
        if (saved) choose(overlay.id);
        return saved;
      });
  };
  const setContent = (
    id: ItemOverlayId,
    content: PlacedOverlay['content'],
  ): Promise<boolean> =>
    editing.change(current =>
      current.map(row => (row.id === id ? {...row, content} : row)),
    );
  const remove = (id: ItemOverlayId): void => {
    deleteSelection(
      1,
      () => reason === undefined && overlays.some(row => row.id === id),
      () => {
        editorTask(
          editing
            .change(current => current.filter(row => row.id !== id))
            .then(saved => {
              if (saved) choose(current => (current === id ? null : current));
            }),
        );
      },
    );
  };
  const entries = (position: number, onSlide = true): readonly MenuEntry[] => {
    const existing = overlayAt(overlays, position);
    if (!onSlide || existing === undefined) {
      return [
        {
          kind: 'item',
          id: 'overlay-add',
          label: '오버레이 추가…',
          ...menuAvailability(addReason(position)),
          onSelect: () => setOpen({kind: 'add', position}),
        },
      ];
    }
    return [
      {
        kind: 'item',
        id: 'overlay-replace',
        label: '오버레이 바꾸기…',
        ...menuAvailability(reason),
        onSelect: () => setOpen({kind: 'replace', id: existing.id}),
      },
      {
        kind: 'item',
        id: 'overlay-remove',
        contextGroup: 'delete',
        label: '오버레이 삭제',
        danger: true,
        ...menuAvailability(reason),
        onSelect: () => remove(existing.id),
      },
    ];
  };

  const target =
    open === null
      ? undefined
      : open.kind === 'replace'
        ? overlays.find(row => row.id === open.id)
        : ({
            id: createItemOverlayId(crypto.randomUUID()),
            name: '',
            from: open.position,
            to: open.position,
            screens: [],
            content: {text: ''},
          } satisfies PlacedOverlay);
  const dialog =
    open === null || target === undefined ? null : (
      <ItemOverlayContent
        creating={open.kind === 'add'}
        overlay={target}
        media={editing.media}
        onClose={() => setOpen(null)}
        onSave={content => {
          if (open.kind === 'replace') return setContent(open.id, content);
          const file =
            'media' in content ? nameOf(editing, content.media) : undefined;
          return add(open.position, content, file);
        }}
      />
    );
  return {
    editing,
    chosen,
    choose,
    entries,
    replaceContent: id => setOpen({kind: 'replace', id}),
    remove,
    dialog,
  };
}
