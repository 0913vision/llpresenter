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
import {alignFrames, type Alignment} from '@core/canvas';
import {flushSync} from 'react-dom';
import type {SlideId} from '@core/schema/common/ids';
import type {ThemeFile} from '@core/schema/screens/theme';
import type {Slide} from '@core/schema/slides/slide';
import type {ShowTile} from '@core/schema/services/showService';
import {
  adjacentSlide,
  boxOfTextElement,
  canTypeInBox,
  ownText,
  fillsItself,
  changeSlides,
  canAddElementFrames,
  withElementFrames,
  takesManyRows,
} from '@core/slides';
import {resolveThemeScreen, themeOfSlide} from '@core/theme';
import {tileDrawing} from '@renderer/pictures/slideDrawing';
import {useThemePlacement} from '@renderer/pictures/useThemePlacement';
import {useCanvasGrid} from '@renderer/platform/canvasGrid';
import {useThemes} from '@renderer/platform/documents/themes';
import {isComposing} from '@renderer/ui/fields/ime';
import {useTextFocus} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import {
  PreviewPicture,
  previewNextAtEnd,
  previewNextText,
  usePreviewScreen,
  type PreviewView,
} from '../SlidePreview';
import {replayFromFields} from '../texts/useSlideText';
import {BoxHandles} from './BoxHandles';
import {FitSign, fitSignDraft} from './FitSign';
import {isShrunk, showsFitSign} from './fitDraft';
import {BOX_HANDLES, insideBox} from './boxFrame';
import {PictureTextField} from './PictureTextField';
import {
  caretAt,
  movePictureCaret,
  PictureGeometry,
  pictureBoxNode,
  selectPictureText,
  type PictureBox,
} from './pictureBoxes';
import {useSlideBoxSelection} from './slideBoxSelection';
import {useBoxGesture} from './useBoxGesture';
import styles from './LargeSlide.module.css';
import {SlideCanvasGuides} from './SlideCanvasGuides';
import {
  SLIDE_CANVAS_FRAME,
  slideObjects,
  withObjectFrame,
  usesNamedFrame,
  type SlideObjectMove,
} from './slideObjects';

interface LargeSlideProps {
  readonly entry: 'view' | 'select' | 'type';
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
      key={`${deck.id}:${tile.slide.id}:${view.id ?? view.role}:${theme.id}:${props.entry}`}
      view={view}
      theme={theme}
      advance={advance}
    />
  );
}

function EditablePicture({
  entry,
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
  const [geometry] = useState(() => new PictureGeometry());
  const host = useRef<HTMLDivElement>(null);
  const enterField = useRef<((text: string) => void) | null>(null);
  /** A press on drawn text that selects it while the pointer moves. */
  const textDrag = useRef<{
    readonly pointerId: number;
    readonly anchor: number;
    readonly elementId: string;
  } | null>(null);
  const pictureId = useId();
  const nudgeRun = useRef({number: 0, lastAt: -Infinity});
  const screens = useThemes(state => state.screens);
  const {slide} = tile;
  const grid = useCanvasGrid();
  const audience = view.role === 'audience';
  const nextAtEnd = previewNextAtEnd(deck, index);
  const next = audience ? null : previewNextText(tiles, index, nextAtEnd);
  const picture = useMemo(
    () =>
      tileDrawing(
        tile,
        {themes: null, screens},
        {theme, tiles, role: view.role, screenId: view.id, next},
      ),
    [tile, tiles, theme, screens, view.role, view.id, next],
  );
  const {drawing, screen: display} = picture;
  const source = resolveThemeScreen(theme, display)?.source;
  const placement = useThemePlacement(drawing);
  const objects = useMemo(
    () => slideObjects(drawing, placement, {theme, source}),
    [drawing, placement, theme, source],
  );
  const boxes = useMemo(() => {
    const eligible = new Map<string, PictureBox>();
    for (const element of drawing?.screen.elements ?? []) {
      if (element.kind !== 'text') continue;
      const name = boxOfTextElement(theme, element);
      if (
        name !== undefined &&
        canTypeInBox(theme, name, {
          slide,
          readOnly: deck.readOnly,
          unlocked: true,
        })
      ) {
        eligible.set(element.id, {element, name});
      }
    }
    return eligible;
  }, [theme, drawing, slide, deck.readOnly]);
  const [selected, setSelected] = useState<readonly string[]>(() => {
    const first = boxes.keys().next().value;
    return entry !== 'view' && first !== undefined ? [first] : [];
  });
  const selectedObjects = selected.flatMap(id => objects.get(id) ?? []);
  const object = selectedObjects.length === 1 ? selectedObjects[0] : undefined;
  const box = object === undefined ? undefined : boxes.get(object.id);
  const automatic = (chosen: PictureBox) =>
    fillsItself(theme, chosen.name) && ownText(slide, chosen.name) === '';
  const [editing, setEditing] = useState(entry === 'type' && box !== undefined);
  const [caret, setCaret] = useState<number | null>(null);
  const wanted = useTextFocus(deck.id);
  const [previous, setPrevious] = useState<typeof wanted>(null);
  if (wanted !== previous) {
    setPrevious(wanted);
    if (wanted?.surface === 'large' && wanted.id === slide.id) {
      const target = [...boxes.values()].find(
        entry => entry.name === wanted.box,
      );
      if (target !== undefined) {
        setSelected([target.element.id]);
        setCaret(wanted.at);
        setEditing(true);
      }
    }
  }
  function editFrame(change: (slide: Slide) => Slide, undoKey?: string): void {
    if (deck.readOnly) return;
    deck.edit(
      slides => changeSlides(slides, new Set([slide.id]), change),
      undoKey,
    );
  }

  function commit(move: SlideObjectMove, undoKey?: string): void {
    editFrame(current => withObjectFrame(current, move), undoKey);
  }

  const arrangementFull = !canAddElementFrames(
    slide,
    selectedObjects.map(value => value.frameKey),
  );
  const canMove =
    !deck.readOnly &&
    (object === undefined || usesNamedFrame(slide, object) || !arrangementFull);

  const align = useRef<((command: Alignment) => void) | null>(null);
  useLayoutEffect(() => {
    align.current = command => {
      const moves = alignFrames(
        command,
        selectedObjects,
        SLIDE_CANVAS_FRAME,
      ).flatMap(({id, frame}) => {
        const target = objects.get(id);
        return target === undefined ? [] : [{object: target, frame}];
      });
      if (
        moves.some(
          ({object: target, frame}) =>
            target.frame.x !== frame.x || target.frame.y !== frame.y,
        )
      ) {
        editFrame(current =>
          withElementFrames(
            current,
            new Map(
              moves.map(({object: target, frame}) => [target.frameKey, frame]),
            ),
          ),
        );
      }
    };
  });
  useLayoutEffect(() => {
    useSlideBoxSelection.setState({
      arrangement: {
        deckId: deck.id,
        slideId: slide.id,
        count: selectedObjects.length,
        limitReached: arrangementFull,
        align: command => align.current?.(command),
      },
    });
  }, [deck.id, slide.id, selectedObjects.length, arrangementFull]);

  const gesture = useBoxGesture(host, grid, commit);
  const shown =
    gesture.draft === null
      ? tiles
      : tiles.map((entry, at) => {
          const draft = gesture.draft;
          return at === index && draft !== null
            ? {
                ...entry,
                slide: withObjectFrame(slide, draft),
              }
            : entry;
        });

  useLayoutEffect(() => {
    if (enterField.current === null) host.current?.focus({preventScroll: true});
    return () => useSlideBoxSelection.setState({box: null, arrangement: null});
  }, []);
  useLayoutEffect(() => {
    const ground = host.current;
    if (ground === null) return undefined;
    return geometry.observe(ground, boxes);
  }, [boxes, geometry]);

  const fitObjects = [...objects.values()].flatMap(value => {
    if (value.element.kind !== 'text') return [];
    const size = placement.texts.get(value.id)?.size;
    return isShrunk(size, value.element.style.size)
      ? [
          {
            object: value,
            size,
            name: boxOfTextElement(theme, value.element) ?? value.id,
          },
        ]
      : [];
  });
  const activeFit = fitObjects.find(value => value.object.id === object?.id);
  const fitName = activeFit?.name;
  const fitSize = activeFit?.size;
  useLayoutEffect(() => {
    useSlideBoxSelection.setState({
      fit:
        fitSignDraft === null || fitName === undefined || fitSize === undefined
          ? null
          : {
              deckId: deck.id,
              slideId: slide.id,
              name: fitName,
              size: fitSize,
              audience,
            },
    });
    return () => useSlideBoxSelection.setState({fit: null});
  }, [deck.id, slide.id, fitName, fitSize, audience]);
  const activeBoxId = audience ? box?.element.id : undefined;
  useLayoutEffect(() => {
    useSlideBoxSelection.setState({
      box:
        activeBoxId !== undefined
          ? {deckId: deck.id, slideId: slide.id, elementId: activeBoxId}
          : null,
    });
  }, [activeBoxId, deck.id, slide.id]);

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
    const anchor = caretAt(
      node,
      {x: event.clientX, y: event.clientY},
      ownText(slide, chosen.name),
    );
    setCaret(anchor);
    setEditing(true);
    // NOTE(0913vision): The field comes after this press, so the drag that
    // goes on would select nothing; it selects from the press while it moves.
    textDrag.current = {
      pointerId: event.pointerId,
      anchor,
      elementId: chosen.element.id,
    };
    host.current?.setPointerCapture(event.pointerId);
  }

  /** Selects drawn text up to the pointer; false when no text drag runs. */
  function dragText(event: PointerEvent<HTMLDivElement>): boolean {
    const drag = textDrag.current;
    if (drag?.pointerId !== event.pointerId) return false;
    if ((event.buttons & 1) === 0) {
      textDrag.current = null;
      return true;
    }
    const ground = host.current;
    const field = ground?.querySelector('textarea');
    const node =
      ground === null ? undefined : pictureBoxNode(ground, drag.elementId);
    if (field != null && node !== undefined) {
      selectPictureText(field, node, {
        anchor: drag.anchor,
        point: {x: event.clientX, y: event.clientY},
      });
      geometry.measure();
    }
    return true;
  }

  function endTextDrag(event: PointerEvent<HTMLDivElement>): boolean {
    if (textDrag.current?.pointerId !== event.pointerId) return false;
    textDrag.current = null;
    return true;
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || !event.isPrimary) return;
    endNudgeRun();
    const {target} = event;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('[data-fit-sign]') !== null) return;
    if (target instanceof HTMLTextAreaElement) {
      if (!box || !host.current) return;
      const node = pictureBoxNode(host.current, box.element.id);
      if (!node) return;
      movePictureCaret(target, node, {
        x: event.clientX,
        y: event.clientY,
        extend: event.shiftKey,
      });
      const anchor =
        target.selectionDirection === 'backward'
          ? target.selectionEnd
          : target.selectionStart;
      textDrag.current = {
        anchor,
        pointerId: event.pointerId,
        elementId: box.element.id,
      };
      target.setPointerCapture(event.pointerId);
      geometry.measure();
      return;
    }
    const handle = BOX_HANDLES.find(
      value => value === target.dataset['boxHandle'],
    );
    if (
      object !== undefined &&
      (handle !== undefined || target.hasAttribute('data-box-edge'))
    ) {
      event.preventDefault();
      stopTyping();
      if (canMove) gesture.start(event, {object, handle, objects});
      return;
    }
    const drawn = target.closest<HTMLElement>(
      '[data-theme-element], [data-theme-background]',
    );
    const id =
      drawn?.dataset['themeElement'] ?? drawn?.dataset['themeBackground'];
    const hit = id === undefined ? undefined : objects.get(id);
    const multiple = event.shiftKey || event.ctrlKey || event.metaKey;
    const chosen =
      hit?.element.kind === 'background' && !multiple && object?.id !== hit.id
        ? undefined
        : hit;
    event.preventDefault();
    if (chosen !== undefined && multiple) {
      stopTyping();
      setSelected(
        selected.includes(chosen.id)
          ? selected.filter(value => value !== chosen.id)
          : [...selected, chosen.id],
      );
      return;
    }
    const point = {x: event.clientX, y: event.clientY};
    const current = host.current;
    const picked =
      chosen ??
      (current !== null &&
      object !== undefined &&
      target.closest('[data-theme-view]') !== null &&
      insideBox(current, object.frame, point)
        ? object
        : undefined);
    if (picked === undefined) {
      setSelected([]);
      stopTyping();
      return;
    }
    setSelected([picked.id]);
    const typed = boxes.get(picked.id);
    if (typed !== undefined && automatic(typed)) stopTyping();
    else if (typed !== undefined) activate(typed, event);
    else {
      stopTyping();
      if (
        !deck.readOnly &&
        (usesNamedFrame(slide, picked) ||
          canAddElementFrames(slide, [picked.frameKey]))
      ) {
        gesture.start(event, {object: picked, objects});
      }
    }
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
    if (event.key === 'Alt' && gesture.updateBypass(true)) {
      event.preventDefault();
      return;
    }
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
      if (event.key === 'F2' || (event.key === 'Enter' && automatic(box))) {
        event.preventDefault();
        typeInSelection();
        return;
      }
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
    if (object === undefined || delta === undefined || ground === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!canMove || gesture.draft !== null) return;
    const step = event.shiftKey ? LARGE_NUDGE : 1;
    const run = nudgeRun.current;
    const now = Date.now();
    if (now - run.lastAt >= NUDGE_PAUSE_MS) run.number += 1;
    run.lastAt = now;
    commit(
      {
        object,
        frame: {
          ...object.frame,
          x: object.frame.x + delta.x * step,
          y: object.frame.y + delta.y * step,
        },
      },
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
        onKeyUp={event => {
          if (event.key === 'Alt' && gesture.updateBypass(false)) {
            event.preventDefault();
          }
        }}
        onPaste={event => {
          if (event.target !== event.currentTarget || box === undefined) return;
          const text = event.clipboardData.getData('text/plain');
          if (text === '') return;
          event.preventDefault();
          typeInSelection(text);
        }}
        onDoubleClick={event => {
          if (!(event.target instanceof Element)) return;
          const id = event.target.closest<HTMLElement>('[data-theme-element]')
            ?.dataset['themeElement'];
          const chosen = id === undefined ? undefined : boxes.get(id);
          if (chosen !== undefined && automatic(chosen)) {
            setSelected([chosen.element.id]);
            typeInSelection();
          }
        }}
        onPointerDownCapture={geometry.measure}
        onPointerDown={pointerDown}
        onPointerMove={event => {
          if (!dragText(event)) gesture.move(event);
        }}
        onPointerUp={event => {
          if (!endTextDrag(event)) gesture.end(event);
        }}
        onPointerCancel={event => {
          endTextDrag(event);
          gesture.cancel();
        }}
        onLostPointerCapture={event => {
          endTextDrag(event);
          gesture.cancel();
        }}
      >
        <PreviewPicture
          tiles={shown}
          index={index}
          view={view}
          nextAtEnd={nextAtEnd}
        />
        {grid.show || gesture.draft !== null ? (
          <SlideCanvasGuides
            spacingPercent={grid.show ? grid.spacingPercent : undefined}
            guides={gesture.draft?.guides}
          />
        ) : null}
        {fitSignDraft === null
          ? null
          : fitObjects
              .filter(value =>
                showsFitSign(fitSignDraft, selected.includes(value.object.id)),
              )
              .map(value => (
                <FitSign
                  key={value.object.id}
                  host={host}
                  frame={value.object.frame}
                  size={value.size}
                  selected={selected.includes(value.object.id)}
                />
              ))}
        {selectedObjects.map(value => (
          <BoxHandles
            key={value.id}
            host={host}
            frame={
              gesture.draft?.object.id === value.id
                ? gesture.draft.frame
                : value.frame
            }
            handles={selectedObjects.length === 1 && canMove}
            typing={editing && box?.element.id === value.id}
          />
        ))}
        {box === undefined || !editing ? null : (
          <PictureTextField
            key={box.element.id}
            ref={enterField}
            place={{deck, tile, theme, box: box.name}}
            picture={box}
            geometry={geometry}
            screen={display.id}
            host={host}
            caret={caret}
            onClose={restoreFocus => {
              if (!audience && restoreFocus) setSelected([]);
              if (restoreFocus) stopTyping();
              else setEditing(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
