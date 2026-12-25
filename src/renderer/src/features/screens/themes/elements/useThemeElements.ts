import {useState} from 'react';
import {
  alignFrames,
  editFrameValue,
  type Alignment,
  frameWithinBounds,
  type ElementFrame,
  type FrameFieldChange,
} from '@core/canvas';
import type {MediaId} from '@core/schema/common/ids';
import {type Screen, THEME_CANVAS} from '@core/schema/screens/screens';
import {
  type OwnThemeScreen,
  type ThemeElement,
  type ThemeFile,
} from '@core/schema/screens/theme';
import {
  addBox,
  changeElement,
  newElement,
  removeElements,
  type AddableKind,
  drawnFrame,
  moveElement,
  type ThemePlacement,
  ownScreenOf,
  pinElement,
  withoutFrameConstraints,
  withScreen,
} from '@core/theme';
import type {ThemeCut} from '../saving/themeDraftHistory';
import type {ThemeSelection} from '../useThemeSelection';
import type {ThemeWrites} from '../saving/useThemeWrites';

/**
 * The canvas the elements are placed on, with the smallest size an element may
 * be given.
 */
export const themeCanvasBounds = {...THEME_CANVAS, minimumSize: 10};

/**
 * Where a new element goes: at a place in the stacking order, at a point of the
 * canvas, or both.
 */
export interface ThemeAddPlacement {
  readonly index?: number;
  readonly point?: {readonly x: number; readonly y: number};
}

interface ThemeTarget {
  readonly theme: ThemeFile;
  readonly screen: Screen;
  readonly screens: readonly Screen[];
}

/** Edits the elements of the screen that is open. */
export function useThemeElements(
  context: {
    readonly scope: string;
    readonly target: ThemeTarget | undefined;
    readonly layout: OwnThemeScreen | null;
    readonly placement: ThemePlacement;
    readonly elementReason: string | undefined;
  },
  writes: Pick<ThemeWrites, 'edit' | 'report'>,
  selection: ThemeSelection,
) {
  const {target, layout, placement, elementReason} = context;
  const {selectedIds, select, selectMany, guardSelection} = selection;
  const [imageRequest, setImageRequest] = useState<{
    readonly options: ThemeAddPlacement;
    readonly unchanged: () => boolean;
  } | null>(null);

  /** Changes the layout of the open screen; undefined refuses the change. */
  const elements = (
    change: (screen: OwnThemeScreen) => OwnThemeScreen | undefined,
    cut?: ThemeCut,
  ): boolean => {
    if (target === undefined || elementReason !== undefined) return false;
    const {screen, screens} = target;
    return writes.edit(
      target.theme.id,
      theme => {
        if (layout === null) return undefined;
        const current = currentLayout(theme, target) ?? layout;
        const changed = change(current);
        if (changed === current) return theme;
        return changed === undefined
          ? undefined
          : withScreen(theme, screen, {layout: changed, screens});
      },
      cut,
    );
  };

  const property = (
    id: string,
    change: (element: ThemeElement) => ThemeElement,
  ): boolean => elements(current => changeElement(current, id, change));

  const frameOf = (id: string): ElementFrame | undefined => {
    const element = layout?.elements.find(entry => entry.id === id);
    return element === undefined || layout === null
      ? undefined
      : drawnFrame(layout, element, placement);
  };

  const frames = (
    moved: ReadonlyArray<{readonly id: string; readonly frame: ElementFrame}>,
    completed?: (saved: boolean) => void,
  ): void => {
    const saved = elements(current => framesMoved(current, moved, placement));
    completed?.(saved);
  };

  const frame = (
    id: string,
    value: ElementFrame,
    completed?: (saved: boolean) => void,
  ): void =>
    frames(
      [{id, frame: frameWithinBounds(value, themeCanvasBounds)}],
      completed,
    );

  const frameValue = (
    id: string,
    value: FrameFieldChange,
    completed?: (frame: ElementFrame | null) => void,
  ): void => {
    const from = frameOf(id);
    if (from === undefined) {
      completed?.(null);
      return;
    }
    const bounds =
      value.field === 'w' || value.field === 'h'
        ? {
            ...themeCanvasBounds,
            width: themeCanvasBounds.width - from.x,
            height: themeCanvasBounds.height - from.y,
          }
        : themeCanvasBounds;
    const to = frameWithinBounds(
      editFrameValue(
        from,
        {...value, keepRatio: value.keepRatio ?? selection.keepRatio},
        bounds,
      ),
      themeCanvasBounds,
    );
    frame(id, to, saved => completed?.(saved ? to : null));
  };

  const add = (
    kind: AddableKind,
    {
      index,
      point,
      media,
    }: ThemeAddPlacement & {readonly media?: MediaId | undefined} = {},
  ): void => {
    if (target === undefined || layout === null) return;
    const {screen, screens} = target;
    let added: ThemeElement | undefined;
    const saved = writes.edit(target.theme.id, theme => {
      const boxed = kind === 'box' ? addBox(theme) : {theme, box: undefined};
      if (boxed === null) return undefined;
      added = newElement(kind, {point, box: boxed.box?.name, media});
      if (added === undefined) return undefined;
      const current = currentLayout(theme, target) ?? layout;
      const at = index ?? current.elements.length;
      return withScreen(boxed.theme, screen, {
        layout: {
          ...current,
          elements: [
            ...current.elements.slice(0, at),
            added,
            ...current.elements.slice(at),
          ],
        },
        screens,
      });
    });
    if (saved && added !== undefined) {
      select(added.id);
      selection.focus(added.id);
    }
  };

  const align = (command: Alignment): void => {
    const chosen = new Set(selectedIds);
    elements(current => {
      const selected = current.elements.flatMap(element =>
        chosen.has(element.id)
          ? [{id: element.id, frame: drawnFrame(current, element, placement)}]
          : [],
      );
      const aligned = alignFrames(command, selected, {
        x: 0,
        y: 0,
        w: THEME_CANVAS.width,
        h: THEME_CANVAS.height,
      });
      const before = new Map<string, ElementFrame>(
        selected.map(value => [value.id, value.frame]),
      );
      if (
        !aligned.some(({id, frame}) => {
          const from = before.get(id);
          return (
            from !== undefined && (frame.x !== from.x || frame.y !== from.y)
          );
        })
      ) {
        return current;
      }
      const moved = new Map(aligned.map(({id, frame}) => [id, frame]));
      return withoutFrameConstraints(
        {
          ...current,
          elements: current.elements.map(element => {
            const to = moved.get(element.id);
            return to === undefined ? element : pinElement(element, to);
          }),
        },
        new Set(moved.keys()),
      );
    });
  };

  const remove = (ids: readonly string[], cut?: ThemeCut): void => {
    const removed = new Set(ids);
    if (!elements(current => removeElements(current, removed), cut)) return;
    const remaining = selectedIds.filter(id => !removed.has(id));
    if (remaining.length !== selectedIds.length) selectMany(remaining);
    selection.focus(remaining.length === 1 ? (remaining[0] ?? null) : null);
  };
  return {
    align,
    imageRequest,
    cancelImage: () => setImageRequest(null),
    confirmImage: (media: MediaId) => {
      if (imageRequest?.unchanged()) {
        add('picture', {...imageRequest.options, media});
      }
      setImageRequest(null);
    },
    requestAdd: (kind: AddableKind, options: ThemeAddPlacement = {}) => {
      if (elementReason !== undefined) return;
      if (kind === 'picture') {
        setImageRequest({options, unchanged: guardSelection()});
      } else add(kind, options);
    },
    elements,
    property,
    frameOf,
    frames,
    frame,
    frameValue,
    nudge: (id: string, delta: {readonly x: number; readonly y: number}) => {
      const from = frameOf(id);
      if (from === undefined) return;
      frame(id, {...from, x: from.x + delta.x, y: from.y + delta.y});
    },
    cut: () => remove(selectedIds, {scope: context.scope, ids: selectedIds}),
    remove,
  };
}

/** The layout of the open screen in a newer state of the theme. */
function currentLayout(
  theme: ThemeFile,
  {screen, screens}: ThemeTarget,
): OwnThemeScreen | null {
  const own = ownScreenOf(theme, screen, screens);
  return own.mode === 'own' ? own : null;
}

/** A layout with elements where they were dragged to. */
export function framesMoved(
  layout: OwnThemeScreen,
  moved: ReadonlyArray<{readonly id: string; readonly frame: ElementFrame}>,
  placement: ThemePlacement,
): OwnThemeScreen | undefined {
  let changed: OwnThemeScreen | undefined = layout;
  for (const {id, frame: to} of moved) {
    const element = layout.elements.find(entry => entry.id === id);
    if (element === undefined || changed === undefined) return undefined;
    changed = moveElement(changed, id, {
      from: drawnFrame(layout, element, placement),
      to,
    });
  }
  return changed;
}
