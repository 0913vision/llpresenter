import {
  useLayoutEffect,
  type JSX,
  type KeyboardEvent,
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
  place,
  picture,
  host,
  caret,
  onClose,
}: {
  readonly place: SlideBox;
  readonly picture: PictureBox;
  readonly host: RefObject<HTMLDivElement | null>;
  readonly caret: number;
  readonly onClose: (restoreFocus: boolean) => void;
}): JSX.Element {
  const {input, initial, many, write} = useSlideText(place);
  const {element} = picture;
  useLayoutEffect(() => {
    const field = input.current;
    if (field === null) return;
    field.focus({preventScroll: true});
    field.setSelectionRange(caret, caret);
  }, [input, caret]);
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
        node?.setAttribute('data-slide-editing', '');
      }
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
      hidden?.removeAttribute('data-slide-editing');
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
      onBlur={() => onClose(false)}
      onChange={event => write(event.currentTarget.value)}
      onKeyDown={keyDown}
    />
  );
}
