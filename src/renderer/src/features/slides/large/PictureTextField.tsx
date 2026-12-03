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
  active,
  onStart,
  onClose,
}: {
  readonly ref: Ref<(text?: string) => void>;
  readonly place: SlideBox;
  readonly picture: PictureBox;
  readonly host: RefObject<HTMLDivElement | null>;
  readonly caret: number | null;
  readonly active: boolean;
  readonly onStart: () => void;
  readonly onClose: (restoreFocus: boolean) => void;
}): JSX.Element {
  const {input, initial, many, write} = useSlideText(place);
  const {element} = picture;
  useImperativeHandle(ref, () => text => {
    const field = input.current;
    if (field === null) return;
    field.focus({preventScroll: true});
    const end = field.value.length;
    field.setSelectionRange(end, end);
    if (text === undefined) return;
    const added = text.slice(0, SLIDE_LIMITS.text - end);
    if (added === '') return;
    field.value += added;
    field.setSelectionRange(field.value.length, field.value.length);
    write(field.value);
  });
  useLayoutEffect(() => {
    const field = input.current;
    if (field === null || !active) return;
    field.focus({preventScroll: true});
    if (caret !== null) field.setSelectionRange(caret, caret);
  }, [input, caret, active]);
  useLayoutEffect(() => {
    const ground = host.current;
    const field = input.current;
    if (ground === null || field === null) return undefined;
    let hidden: HTMLElement | undefined;
    const measure = (): void => {
      const node = pictureBoxNode(ground, element.id);
      if (hidden !== node) {
        hidden?.removeAttribute('data-slide-editing');
        hidden = node;
      }
      if (node !== undefined) {
        node.toggleAttribute('data-slide-editing', active);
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
      hidden?.removeAttribute('data-slide-editing');
    };
  }, [host, input, element, active]);
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (isComposing(event)) return;
    if (active && event.key === 'Escape' && !hasModifier(event)) {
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
      data-active={active}
      tabIndex={active ? undefined : -1}
      aria-label={picture.name}
      defaultValue={initial}
      maxLength={SLIDE_LIMITS.text}
      spellCheck={false}
      onBlur={() => {
        if (active) onClose(false);
      }}
      onCompositionStart={onStart}
      onChange={event => {
        onStart();
        write(event.currentTarget.value);
      }}
      onKeyDown={keyDown}
    />
  );
}
