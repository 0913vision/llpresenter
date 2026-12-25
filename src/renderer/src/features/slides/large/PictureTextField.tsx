import {normalizeSlideText} from '@core/common/slideText';
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import {fillsItself, filledText} from '@core/slides';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {bulletClass} from '@renderer/rendering/theme/textRows';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {listKeys} from '../texts/listKeys';
import type {SlideBox} from '../texts/SlideTextArea';
import {replayFromFields, useSlideText} from '../texts/useSlideText';
import {
  movePictureCaret,
  type PictureGeometry,
  pictureBoxNode,
  placeEmptyBullet,
  placePictureSelection,
  type PictureBox,
} from './pictureBoxes';
import styles from './LargeSlide.module.css';

/** Keep React's change tracker in sync with the key handled by the host. */
function insertText(field: HTMLTextAreaElement, text: string): void {
  const start = field.selectionStart;
  const end = field.selectionEnd;
  field.value = field.value.slice(0, start) + text + field.value.slice(end);
  const at = start + text.length;
  field.setSelectionRange(at, at);
}

/** The field shown at the place and size of a drawn text box. */
export function PictureTextField({
  ref,
  place,
  picture,
  host,
  geometry,
  screen,
  caret,
  onClose,
}: {
  readonly ref: Ref<(text: string) => void>;
  readonly place: SlideBox;
  readonly picture: PictureBox;
  readonly host: RefObject<HTMLDivElement | null>;
  readonly geometry: PictureGeometry;
  readonly screen: string;
  readonly caret: number | null;
  readonly onClose: (restoreFocus: boolean) => void;
}): JSX.Element {
  const {
    input,
    initial,
    many,
    write: save,
    attributes,
  } = useSlideText(place, 'large');
  function write(text: string, separate = false): void {
    save(text, separate);
    geometry.measure();
  }
  const {element} = picture;
  const [automatic] = useState(() =>
    initial === '' && fillsItself(place.theme, place.box)
      ? filledText(place.theme, place.tile, place.box)
      : null,
  );
  const selection = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const windowBlurred = useRef(false);
  useImperativeHandle(ref, () => text => {
    const field = input.current;
    if (field === null) return;
    const start = field.selectionStart;
    const end = field.selectionEnd;
    const added = normalizeSlideText(text).slice(
      0,
      SLIDE_LIMITS.text - field.value.length + end - start,
    );
    if (added === '') return;
    insertText(field, added);
    write(field.value);
  });
  useLayoutEffect(() => {
    const field = input.current;
    if (field === null) return;
    field.focus({preventScroll: true});
    if (automatic !== null && caret === null) {
      field.select();
      return;
    }
    const at = caret ?? field.value.length;
    field.setSelectionRange(at, at);
  }, [input, caret, automatic]);
  useLayoutEffect(() => {
    const field = input.current;
    if (field === null) return undefined;
    const layer = selection.current;
    const clear = (): void => {
      layer?.replaceChildren();
    };
    const refresh = (node: HTMLElement | undefined): void => {
      if (
        windowBlurred.current ||
        field.ownerDocument.activeElement !== field
      ) {
        clear();
        return;
      }
      updateBullet(input, marker, {host, element});
      if (node && selection.current) {
        placePictureSelection(selection.current, field, {node, element});
      } else clear();
    };
    const selectionChanged = (): void =>
      refresh(
        host.current ? pictureBoxNode(host.current, element.id) : undefined,
      );
    const events = [
      'selectionchange',
      'input',
      'keydown',
      'keyup',
      'pointerup',
      'scroll',
      'compositionupdate',
      'compositionend',
      'focus',
    ];
    const blurWindow = (): void => {
      windowBlurred.current = true;
      clear();
    };
    const focusWindow = (): void => {
      windowBlurred.current = false;
      selectionChanged();
    };
    for (const event of events) field.addEventListener(event, selectionChanged);
    const ground = host.current;
    ground?.addEventListener('scroll', selectionChanged, true);
    field.addEventListener('blur', clear);
    window.addEventListener('blur', blurWindow);
    window.addEventListener('focus', focusWindow);
    const unbind = geometry.bind({
      field,
      picture,
      slide: place.tile.slide.id,
      theme: place.theme.id,
      screen,
      overrides: place.tile.slide.boxOverrides !== undefined,
      refresh,
    });
    return () => {
      unbind();
      for (const event of events) {
        field.removeEventListener(event, selectionChanged);
      }
      ground?.removeEventListener('scroll', selectionChanged, true);
      field.removeEventListener('blur', clear);
      window.removeEventListener('blur', blurWindow);
      window.removeEventListener('focus', focusWindow);
      clear();
    };
  }, [
    host,
    input,
    element,
    geometry,
    picture,
    place.tile.slide,
    place.theme.id,
    screen,
  ]);
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (isComposing(event)) return;
    listKeys(event, {
      bullets: element.style.bullets === true,
      many,
      stay: true,
      write,
    });
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && !hasModifier(event)) {
      event.stopPropagation();
      event.preventDefault();
      onClose(true);
    } else if (event.key === 'Enter' && !many) {
      event.preventDefault();
    } else {
      replayFromFields(place.deck, event);
    }
  }
  return (
    <>
      <div
        ref={marker}
        className={`${styles.emptyBullet} ${bulletClass}`}
        hidden
        aria-hidden="true"
      />
      <div
        ref={selection}
        className={styles.listSelection}
        aria-hidden="true"
      />
      <textarea
        {...attributes}
        ref={input}
        data-slide-field={place.tile.slide.id}
        data-slide-box={place.box}
        className={styles.field}
        aria-label={picture.name}
        defaultValue={automatic ?? initial}
        maxLength={SLIDE_LIMITS.text}
        style={{caretColor: 'transparent'}}
        spellCheck={false}
        onMouseDown={event => {
          if (event.button !== 0 || host.current === null) return;
          event.preventDefault();
          if (event.detail === 1) return;
          geometry.measure();
          const node = pictureBoxNode(host.current, element.id);
          if (node === undefined) return;
          movePictureCaret(event.currentTarget, node, {
            x: event.clientX,
            y: event.clientY,
            count: event.detail,
            extend: event.shiftKey,
          });
          geometry.measure();
        }}
        onBlur={() => {
          updateBullet(input, marker, {host, element});
          onClose(false);
        }}
        onChange={event => {
          write(event.currentTarget.value);
        }}
        onKeyDown={keyDown}
      />
    </>
  );
}

function updateBullet(
  input: RefObject<HTMLTextAreaElement | null>,
  marker: RefObject<HTMLDivElement | null>,
  {
    host,
    element,
  }: {host: RefObject<HTMLDivElement | null>; element: PictureBox['element']},
): void {
  const field = input.current;
  const dot = marker.current;
  const ground = host.current;
  if (field === null || dot === null || ground === null) return;
  const node = pictureBoxNode(ground, element.id);
  if (node === undefined || field.ownerDocument.activeElement !== field) {
    if (!dot.hidden) dot.hidden = true;
    return;
  }
  placeEmptyBullet(dot, field, {node, element});
}
