import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {flushSync} from 'react-dom';
import type {SlideId} from '@core/schema/common/ids';
import type {ThemeFile, ThemeFrame} from '@core/schema/screens/theme';
import type {ShowTile} from '@core/schema/services/showService';
import {
  adjacentSlide,
  boxOfTextElement,
  boxOverrideOf,
  canAddBoxOverride,
  canTypeInBox,
  ownText,
  slideScreenOf,
  takesManyRows,
  withBoxOverride,
} from '@core/slides';
import {themeOfSlide} from '@core/theme';
import {pictureScreen} from '@renderer/pictures/slideDrawing';
import {useThemes} from '@renderer/platform/documents/themes';
import {isComposing} from '@renderer/ui/fields/ime';
import type {SlideDeck} from '../slideDeck';
import {
  PreviewPicture,
  previewNextAtEnd,
  usePreviewScreen,
  type PreviewView,
} from '../SlidePreview';
import {useOpenBoxes} from '../texts/useOwnText';
import {replayFromFields} from '../texts/useSlideText';
import {BoxHandles} from './BoxHandles';
import {BOX_HANDLES, boxPlane, insideBox, moveBoxFrame} from './boxFrame';
import {PictureTextField} from './PictureTextField';
import {
  caretAt,
  markPictureBoxes,
  pictureBoxNode,
  type PictureBox,
} from './pictureBoxes';
import {editSlideBox, useSlideBoxSelection} from './slideBoxSelection';
import {useBoxGesture} from './useBoxGesture';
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
const LARGE_NUDGE = 10;
const NUDGE_PAUSE_MS = 1_000;
const NUDGES = new Map([
  ['ArrowLeft', {x: -1, y: 0}],
  ['ArrowRight', {x: 1, y: 0}],
  ['ArrowUp', {x: 0, y: -1}],
  ['ArrowDown', {x: 0, y: 1}],
]);

/** A slide in the grid's place, on the inspector's screen. */
export function LargeSlide(props: LargeSlideProps): JSX.Element {
  const {views} = usePreviewScreen();
  const themes = useThemes(state => state.themes);
  const {tile, deck} = props;
  const view =
    views.length > 1
      ? (views.find(screen => screen.role === 'audience') ?? AUDIENCE)
      : (views[0] ?? AUDIENCE);
  const theme = themeOfSlide(themes, tile.slide);
  function advance(direction: -1 | 1): void {
    const after = adjacentSlide(deck.slides, tile.slide.id, {
      direction,
      themes,
    });
    if (after !== undefined) props.onOpen(after);
  }
  return (
    <EditablePicture
      {...props}
      key={`${deck.id}:${tile.slide.id}:${view.id ?? view.role}:${theme.id}`}
      view={view}
      theme={theme}
      advance={advance}
    />
  );
}

function EditablePicture({
  deck,
  tiles,
  index,
  tile,
  view,
  theme,
  advance,
  onClose,
}: Omit<LargeSlideProps, 'onOpen'> & {
  readonly view: PreviewView;
  readonly theme: ThemeFile;
  readonly advance: (direction: -1 | 1) => void;
}): JSX.Element {
  const host = useRef<HTMLDivElement>(null);
  const enterField = useRef<((text: string) => void) | null>(null);
  const pictureId = useId();
  const nudgeRun = useRef({number: 0, lastAt: -Infinity});
  const screens = useThemes(state => state.screens);
  const {slide} = tile;
  const audience = view.role === 'audience';
  const unlocked = useOpenBoxes(deck.id, slide.id, slide.theme);
  const boxes = useMemo(() => {
    const screen = slideScreenOf(
      theme,
      pictureScreen(screens, {role: view.role, screenId: view.id}),
      slide.boxOverrides,
    );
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
  }, [theme, screens, view.role, view.id, slide, deck.readOnly, unlocked]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [caret, setCaret] = useState<number | null>(null);
  const box = selected === null ? undefined : boxes.get(selected);
  const savedFrame =
    box === undefined ? undefined : boxOverrideOf(slide, box.name)?.frame;
  function commit(
    chosen: PictureBox,
    frame: ThemeFrame,
    undoKey?: string,
  ): void {
    editSlideBox(
      deck,
      {slideId: slide.id, name: chosen.name, undoKey},
      {frame},
    );
  }
  const gesture = useBoxGesture(host, commit);
  const shown =
    gesture.draft === null
      ? tiles
      : tiles.map((entry, at) => {
          const draft = gesture.draft;
          return at === index && draft !== null
            ? {
                ...entry,
                slide: withBoxOverride(slide, draft.box, {frame: draft.frame}),
              }
            : entry;
        });

  useLayoutEffect(() => {
    host.current?.focus({preventScroll: true});
    return () => useSlideBoxSelection.setState({box: null});
  }, []);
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

  function choose(chosen: PictureBox | undefined): void {
    setSelected(chosen?.element.id ?? null);
    useSlideBoxSelection.setState({
      box:
        audience && chosen !== undefined
          ? {deckId: deck.id, slideId: slide.id, elementId: chosen.element.id}
          : null,
    });
  }

  function stopTyping(): void {
    setEditing(false);
    host.current?.focus({preventScroll: true});
  }

  function endNudgeRun(): void {
    nudgeRun.current.lastAt = -Infinity;
  }

  function activate(
    chosen: PictureBox,
    event: PointerEvent<HTMLDivElement>,
  ): void {
    const node =
      host.current === null
        ? undefined
        : pictureBoxNode(host.current, chosen.element.id);
    if (node === undefined) return;
    setCaret(
      caretAt(
        node,
        {x: event.clientX, y: event.clientY},
        ownText(slide, chosen.name),
      ),
    );
    setEditing(true);
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !event.isPrimary) return;
    endNudgeRun();
    const {target} = event;
    if (
      !(target instanceof HTMLElement) ||
      target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    const handle = BOX_HANDLES.find(
      value => value === target.dataset['boxHandle'],
    );
    if (
      box !== undefined &&
      (handle !== undefined || target.hasAttribute('data-box-edge'))
    ) {
      event.preventDefault();
      stopTyping();
      if (canAddBoxOverride(slide, box.name)) {
        gesture.start(event, {box, frame: savedFrame, handle});
      }
      return;
    }
    const id = target.closest<HTMLElement>('[data-slide-edit-box]')?.dataset[
      'themeElement'
    ];
    const chosen =
      target.closest('[data-theme-view]') === null
        ? undefined
        : id === undefined
          ? selectedBoxAt(event)
          : boxes.get(id);
    event.preventDefault();
    if (chosen === undefined) {
      choose(undefined);
      stopTyping();
      return;
    }
    choose(chosen);
    activate(chosen, event);
  }

  function selectedBoxAt(
    event: PointerEvent<HTMLDivElement>,
  ): PictureBox | undefined {
    return audience &&
      box !== undefined &&
      insideBox(
        event.currentTarget,
        {box, frame: savedFrame},
        {x: event.clientX, y: event.clientY},
      )
      ? box
      : undefined;
  }

  function typeInSelection(text?: string): void {
    flushSync(() => {
      setCaret(null);
      setEditing(true);
    });
    if (text !== undefined) enterField.current?.(text);
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (
      event.defaultPrevented ||
      event.target !== event.currentTarget ||
      document.activeElement !== event.currentTarget ||
      editing
    ) {
      return;
    }
    if (isComposing(event)) {
      if (box !== undefined) typeInSelection();
      return;
    }
    replayFromFields(deck, event);
    if (event.ctrlKey || event.metaKey || event.altKey) {
      endNudgeRun();
      return;
    }
    if (event.key === 'Escape' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (!gesture.cancel()) onClose();
      return;
    }
    if (
      (event.key === 'PageUp' || event.key === 'PageDown') &&
      !event.shiftKey
    ) {
      event.preventDefault();
      event.stopPropagation();
      advance(event.key === 'PageUp' ? -1 : 1);
      return;
    }
    if (box !== undefined) {
      const text =
        event.key === 'Enter' && takesManyRows(theme, box.name)
          ? '\n'
          : Array.from(event.key).length === 1
            ? event.key
            : undefined;
      if (text !== undefined) {
        event.preventDefault();
        typeInSelection(text);
        return;
      }
    }
    const delta = NUDGES.get(event.key);
    const ground = host.current;
    if (
      !audience ||
      box === undefined ||
      delta === undefined ||
      ground === null
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!canAddBoxOverride(slide, box.name) || gesture.draft !== null) return;
    const plane = boxPlane(ground, box, savedFrame);
    if (plane === undefined) return;
    const step = event.shiftKey ? LARGE_NUDGE : 1;
    const run = nudgeRun.current;
    const now = Date.now();
    if (now - run.lastAt >= NUDGE_PAUSE_MS) run.number += 1;
    run.lastAt = now;
    commit(
      box,
      moveBoxFrame(plane.frame, {x: delta.x * step, y: delta.y * step}),
      `nudge:${pictureId}:${run.number}`,
    );
  }

  return (
    <div
      className={styles.view}
      onPointerDown={event => {
        if (event.target === event.currentTarget) pointerDown(event);
      }}
    >
      <div
        ref={host}
        className={styles.picture}
        data-slide-surface
        data-box-editing={audience || undefined}
        role="group"
        aria-label="슬라이드 편집"
        tabIndex={-1}
        onBlur={endNudgeRun}
        onKeyDown={keyDown}
        onPaste={event => {
          if (event.target !== event.currentTarget || box === undefined) return;
          const text = event.clipboardData.getData('text/plain');
          if (text === '') return;
          event.preventDefault();
          typeInSelection(text);
        }}
        onPointerDown={pointerDown}
        onPointerMove={gesture.move}
        onPointerUp={gesture.end}
        onPointerCancel={gesture.cancel}
        onLostPointerCapture={gesture.cancel}
      >
        <PreviewPicture
          tiles={shown}
          index={index}
          view={view}
          nextAtEnd={previewNextAtEnd(deck, index)}
        />
        {audience && box !== undefined ? (
          <BoxHandles
            host={host}
            box={box}
            frame={gesture.draft?.frame ?? savedFrame}
          />
        ) : null}
        {box === undefined || !editing ? null : (
          <PictureTextField
            key={box.element.id}
            ref={enterField}
            place={{deck, tile, theme, box: box.name}}
            picture={box}
            host={host}
            caret={caret}
            onClose={restoreFocus => {
              if (!audience) choose(undefined);
              if (restoreFocus) stopTyping();
              else setEditing(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
