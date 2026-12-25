import {type JSX, type KeyboardEvent} from 'react';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import type {ShowTile} from '@core/schema/services/showService';
import type {ThemeFile} from '@core/schema/screens/theme';
import {filledText} from '@core/slides';
import {classNames} from '@renderer/ui/classNames';
import {isComposing} from '@renderer/ui/fields/ime';
import {hasModifier} from '@renderer/ui/keys/modifierKeys';
import field from '@renderer/ui/fields/TextField.module.css';
import {focusSlides, selectInDeck} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import {listKeys} from './listKeys';
import {templateTokens} from '@core/theme';
import {useSlideText} from './useSlideText';
import styles from './SlideTextField.module.css';

/** One text box of one slide of a deck, with the theme that defines it. */
export interface SlideBox {
  readonly deck: SlideDeck;
  readonly tile: ShowTile;
  readonly theme: ThemeFile;
  readonly box: string;
}

/** The text of one box of a slide, or the text its slide before shows. */
export function SlideTextArea({
  id,
  label,
  inList = false,
  locked = false,
  ...place
}: SlideBox & {
  readonly id?: string | undefined;
  /** Its accessible name, when no label element names it. */
  readonly label?: string | undefined;
  readonly inList?: boolean;
  /** Shows what fills the box, which can't be typed over. */
  readonly locked?: boolean;
}): JSX.Element {
  const {deck, tile, theme, box} = place;
  const {slide} = tile;
  const readOnly = deck.readOnly || locked;
  const {input, value, many, initial, write, attributes} = useSlideText(
    place,
    inList ? 'list' : 'inspector',
  );
  const bullets = [
    ...Object.values(theme.screens),
    ...Object.values(theme.others ?? {}),
  ].some(
    screen =>
      screen.mode === 'own' &&
      screen.elements.some(
        element =>
          element.kind === 'text' &&
          element.style.bullets &&
          templateTokens(element.content).has(box),
      ),
  );
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.defaultPrevented || isComposing(event)) return;
    if (listKeys(event, {bullets, many, stay: false, write})) return;
    // NOTE(0913vision): A one-row box holds no line break, so Shift+Enter
    // leaves it as Enter does instead of typing a space.
    const enter =
      event.key === 'Enter' &&
      !many &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey;
    const escape = event.key === 'Escape' && !hasModifier(event);
    if (!enter && !escape) return;
    event.preventDefault();
    event.stopPropagation();
    if (inList) {
      event.currentTarget
        .closest<HTMLElement>('[data-slide-surface]')
        ?.focus({preventScroll: true});
      if (escape) selectInDeck(deck, {type: 'click', id: slide.id});
    } else {
      focusSlides();
    }
  };
  return (
    <textarea
      {...attributes}
      ref={input}
      id={id}
      data-slide-field={slide.id}
      data-slide-box={box}
      aria-label={label}
      className={classNames(field.textarea, styles.input)}
      style={{tabSize: 3}}
      rows={many ? Math.max(1, value.split('\n').length) : 1}
      maxLength={SLIDE_LIMITS.text}
      defaultValue={initial}
      placeholder={filledText(theme, tile, box)}
      readOnly={readOnly}
      spellCheck={false}
      onChange={event => {
        if (readOnly) return;
        write(event.currentTarget.value);
      }}
      onKeyDown={keyDown}
    />
  );
}
