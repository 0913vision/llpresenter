import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type JSX,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {bulletClass} from '@renderer/rendering/theme/textRows';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import {listKeys} from '../texts/listKeys';
import type {SlideBox} from '../texts/SlideTextArea';
import {replayFromFields, useSlideText} from '../texts/useSlideText';
import {
  movePictureCaret,
  observePicture,
  pictureBoxNode,
  placeEmptyBullet,
  placeListSelection,
  placePictureField,
  type PictureBox,
} from './pictureBoxes';
import styles from './LargeSlide.module.css';

/** The field shown at the place and size of a drawn text box. */
export function PictureTextField({
  ref,
  place,
  picture,
  host,
  caret,
  onClose,
}: {
  readonly ref: Ref<(text: string) => void>;
  readonly place: SlideBox;
  readonly picture: PictureBox;
  readonly host: RefObject<HTMLDivElement | null>;
  readonly caret: number | null;
  readonly onClose: (restoreFocus: boolean) => void;
}): JSX.Element {
  const {input, initial, many, write, attributes} = useSlideText(
    place,
    'large',
  );
  const {element} = picture;
  const selection = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => text => {
    const field = input.current;
    if (field === null) return;
    const added = text.slice(0, SLIDE_LIMITS.text - field.value.length);
    if (added === '') return;
    field.value += added;
    field.setSelectionRange(field.value.length, field.value.length);
    write(field.value);
    updateBullet(input, marker, {host, element});
  });
  useLayoutEffect(() => {
    const field = input.current;
    if (field === null) return;
    field.focus({preventScroll: true});
    const at = caret ?? field.value.length;
    field.setSelectionRange(at, at);
  }, [input, caret]);
  useLayoutEffect(() => {
    const ground = host.current;
    const field = input.current;
    if (ground === null || field === null) return undefined;
    const refresh = (): void => {
      updateBullet(input, marker, {host, element});
      const node = pictureBoxNode(ground, element.id);
      if (node && selection.current) {
        placeListSelection(selection.current, field, {node, element});
      }
    };
    const measure = (): void => {
      const node = pictureBoxNode(ground, element.id);
      if (node !== undefined) {
        placePictureField(field, node, {
          host: ground,
          element,
        });
      }
      refresh();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(ground);
    field.addEventListener('selectionchange', refresh);
    const redraw = observePicture(ground, measure);
    return () => {
      resize.disconnect();
      redraw.disconnect();
      field.removeEventListener('selectionchange', refresh);
    };
  }, [host, input, element]);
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
        defaultValue={initial}
        maxLength={SLIDE_LIMITS.text}
        style={{tabSize: 3}}
        spellCheck={false}
        onMouseDown={event => {
          if (
            event.button !== 0 ||
            (event.detail < 2 &&
              !event.currentTarget.hasAttribute('data-list-selection')) ||
            host.current === null
          ) {
            return;
          }
          const node = pictureBoxNode(host.current, element.id);
          if (node === undefined) return;
          event.preventDefault();
          movePictureCaret(event.currentTarget, node, {
            x: event.clientX,
            y: event.clientY,
          });
        }}
        onBlur={() => {
          updateBullet(input, marker, {host, element});
          onClose(false);
        }}
        onChange={event => {
          write(event.currentTarget.value);
          updateBullet(input, marker, {host, element});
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
