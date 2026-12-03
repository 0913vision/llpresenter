import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import type {ThemeFile} from '@core/schema/screens/theme';
import type {ShowTile} from '@core/schema/services/showService';
import {
  adjacentSlide,
  boxOfTextElement,
  canTypeInBox,
  ownText,
} from '@core/slides';
import {themeOfSlide, themeScreenOf} from '@core/theme';
import {pictureScreen} from '@renderer/pictures/slideDrawing';
import {useThemes} from '@renderer/platform/documents/themes';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import type {SlideDeck} from '../slideDeck';
import {
  PreviewPicture,
  previewNextAtEnd,
  usePreviewScreen,
  type PreviewView,
} from '../SlidePreview';
import {useOpenBoxes} from '../texts/useOwnText';
import {replayFromFields} from '../texts/useSlideText';
import {PictureTextField} from './PictureTextField';
import {DraftBox} from './DraftBox';
import {selectDraftBox} from './draftBoxState';
import {showInspectorTab} from '../inspector/inspectorTab';
import {caretAt, markPictureBoxes, type PictureBox} from './pictureBoxes';
import styles from './LargeSlide.module.css';

interface LargeSlideProps {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  readonly index: number;
  readonly tile: ShowTile;
  readonly onOpen: (id: SlideId) => void;
  readonly onClose: () => void;
}

const AUDIENCE: PreviewView = {id: undefined, role: 'audience'};

function directionOf(key: string): -1 | 1 | undefined {
  if (key === 'PageUp') return -1;
  if (key === 'PageDown') return 1;
  return undefined;
}

/** A slide in the grid's place, on the inspector's screen. */
export function LargeSlide({
  deck,
  tiles,
  index,
  tile,
  onOpen,
  onClose,
}: LargeSlideProps): JSX.Element {
  const {views} = usePreviewScreen();
  const themes = useThemes(state => state.themes);
  const view =
    views.length > 1
      ? (views.find(screen => screen.role === 'audience') ?? AUDIENCE)
      : (views[0] ?? AUDIENCE);
  const theme = themeOfSlide(themes, tile.slide);
  const panel = useRef<HTMLDivElement>(null);
  const focus = (): void => panel.current?.focus({preventScroll: true});
  useLayoutEffect(() => {
    panel.current?.focus({preventScroll: true});
  }, [tile.slide.id]);
  function keyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.defaultPrevented || isComposing(event)) return;
    if (event.target !== event.currentTarget) return;
    replayFromFields(deck, event);
    if (hasModifier(event)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    const direction = directionOf(event.key);
    if (direction === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const after = adjacentSlide(deck.slides, tile.slide.id, {
      direction,
      themes,
    });
    if (after !== undefined) onOpen(after);
  }
  return (
    <div
      ref={panel}
      className={styles.view}
      role="group"
      aria-label="슬라이드 편집"
      data-slide-surface
      tabIndex={-1}
      onKeyDown={keyDown}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <EditablePicture
        key={`${tile.slide.id}:${view.id ?? view.role}:${theme.id}`}
        deck={deck}
        tiles={tiles}
        index={index}
        tile={tile}
        view={view}
        theme={theme}
        onFocus={focus}
        onClose={onClose}
      />
    </div>
  );
}

function EditablePicture({
  deck,
  tiles,
  index,
  tile,
  view,
  theme,
  onFocus,
  onClose,
}: Omit<LargeSlideProps, 'onOpen'> & {
  readonly view: PreviewView;
  readonly theme: ThemeFile;
  readonly onFocus: () => void;
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => () => selectDraftBox(null), []);
  const screens = useThemes(state => state.screens);
  const screen = themeScreenOf(
    theme,
    pictureScreen(screens, {role: view.role, screenId: view.id}),
  );
  const {slide} = tile;
  const unlocked = useOpenBoxes(deck.id, slide.id, slide.theme);
  const boxes = useMemo(() => {
    const eligible = new Map<string, PictureBox>();
    for (const element of screen?.elements ?? []) {
      if (element.kind !== 'text') continue;
      const name = boxOfTextElement(theme, element);
      if (
        name !== undefined &&
        canTypeInBox(theme, name, {
          slide,
          readOnly: deck.readOnly,
          unlocked: unlocked?.has(name) ?? false,
        })
      ) {
        eligible.set(element.id, {element, name});
      }
    }
    return eligible;
  }, [screen, theme, slide, deck.readOnly, unlocked]);
  const draftValue: unknown = import.meta.env.VITE_SLIDE_EDIT_DRAFT;
  const draft = typeof draftValue === 'string' ? draftValue : '';

  const [selected, setSelected] = useState<{
    id: string;
    frame: {x: number; y: number; width: number; height: number};
  } | null>(null);
  const [editing, setEditing] = useState<{id: string; caret: number} | null>(
    null,
  );
  const box = editing === null ? undefined : boxes.get(editing.id);
  useLayoutEffect(() => {
    const ground = host.current;
    if (ground === null) return undefined;
    const mark = (): void => markPictureBoxes(ground, boxes);
    mark();
    const redraw = new MutationObserver(mark);
    redraw.observe(ground, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    return () => redraw.disconnect();
  }, [boxes]);
  function clicked(event: MouseEvent<HTMLDivElement>): void {
    const {target} = event;
    if (
      !(target instanceof HTMLElement) ||
      target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (target.closest('[data-theme-view]') === null) {
      onClose();
      return;
    }
    const node = target.closest<HTMLElement>('[data-theme-element]');
    const id = node?.dataset['themeElement'];
    const chosen = id === undefined ? undefined : boxes.get(id);
    if (node === null || chosen === undefined) {
      selectDraftBox(null);
      setSelected(null);
      setEditing(null);
      onFocus();
      return;
    }
    if (draft && event.detail < 2) {
      const bounds = node.getBoundingClientRect();
      const root = host.current?.getBoundingClientRect();
      if (root !== undefined) {
        setSelected({
          id: chosen.element.id,
          frame: {
            x: bounds.left - root.left,
            y: bounds.top - root.top,
            width: bounds.width,
            height: bounds.height,
          },
        });
      }
      selectDraftBox(chosen.element.id, chosen.element.style.size);
      if (draft === 'panel') showInspectorTab('look');
      setEditing(null);
      return;
    }
    setEditing({
      id: chosen.element.id,
      caret: caretAt(
        node,
        {x: event.clientX, y: event.clientY},
        ownText(slide, chosen.name),
      ),
    });
  }
  return (
    <div ref={host} className={styles.picture} onClick={clicked}>
      <PreviewPicture
        tiles={tiles}
        index={index}
        view={view}
        nextAtEnd={previewNextAtEnd(deck, index)}
      />
      {draft && selected !== null && editing === null ? (
        <DraftBox
          key={selected.id}
          host={host}
          id={selected.id}
          initial={selected.frame}
          variant={draft}
          onEdit={() => {
            setEditing({
              id: selected.id,
              caret: ownText(slide, boxes.get(selected.id)?.name ?? '').length,
            });
          }}
        />
      ) : null}
      {box === undefined || editing === null ? null : (
        <PictureTextField
          key={editing.id}
          place={{deck, tile, theme, box: box.name}}
          picture={box}
          host={host}
          caret={editing.caret}
          onClose={restoreFocus => {
            setEditing(before => (before?.id === editing.id ? null : before));
            if (restoreFocus) onFocus();
          }}
        />
      )}
    </div>
  );
}
