import {
  useImperativeHandle,
  useLayoutEffect,
  type JSX,
  type KeyboardEvent,
  type Ref,
  type RefObject,
} from 'react';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import type {SlideBox} from '../texts/SlideTextArea';
import {replayFromFields, useSlideText} from '../texts/useSlideText';
import {
  movePictureCaret,
  pictureBoxNode,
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
  const {input, initial, many, write} = useSlideText(place);
  const {element} = picture;
  useImperativeHandle(ref, () => text => {
    const field = input.current;
    if (field === null) return;
    const added = text.slice(0, SLIDE_LIMITS.text - field.value.length);
    if (added === '') return;
    field.value += added;
    field.setSelectionRange(field.value.length, field.value.length);
    write(field.value);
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
    const measure = (): void => {
      const node = pictureBoxNode(ground, element.id);
      if (node !== undefined) {
        placePictureField(field, node, {
          host: ground,
          element,
        });
      }
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(ground);
    const redraw = new MutationObserver(measure);
    redraw.observe(ground, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
    return () => {
      resize.disconnect();
      redraw.disconnect();
    };
  }, [host, input, element]);
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (isComposing(event)) return;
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
    <textarea
      ref={input}
      className={styles.field}
      aria-label={picture.name}
      defaultValue={initial}
      maxLength={SLIDE_LIMITS.text}
      spellCheck={false}
      onMouseDown={event => {
        if (event.button !== 0 || event.detail < 2 || host.current === null) {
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
      onBlur={() => onClose(false)}
      onChange={event => write(event.currentTarget.value)}
      onKeyDown={keyDown}
    />
  );
}
