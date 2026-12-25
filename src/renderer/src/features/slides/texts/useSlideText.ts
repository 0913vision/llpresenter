import {useRef, type KeyboardEvent} from 'react';
import {
  changeSlides,
  fillsItself,
  ownText,
  takesManyRows,
  withOwnText,
} from '@core/slides';
import {hasPropertyDraft} from '@renderer/ui/fields/propertyHistory';
import {isComposing} from '@renderer/ui/fields/ime';
import {useTypedValue} from '@renderer/ui/fields/typedValue';
import type {SlideBox} from './SlideTextArea';
import {keepOwnTextOpen} from './useOwnText';

/** The text of a slide box and the shared path for edits from its fields. */
export function useSlideText(place: SlideBox) {
  const {
    deck,
    tile: {slide},
    theme,
    box,
  } = place;
  const input = useRef<HTMLTextAreaElement>(null);
  const value = ownText(slide, box);
  const many = takesManyRows(theme, box);
  const shown = useTypedValue(input, value);
  return {
    input,
    value,
    many,
    initial: shown.initial,
    write: (text: string, separate = false): void => {
      const own = many ? text : text.replace(/\s*\n\s*/gu, ' ');
      if (own === '' && value !== '' && fillsItself(theme, box)) {
        keepOwnTextOpen(place);
      }
      deck.edit(
        slides =>
          changeSlides(slides, new Set([slide.id]), entry =>
            withOwnText(entry, box, own),
          ),
        separate ? undefined : `text:${slide.id}:${box}`,
      );
      shown.typed(text);
    },
  };
}

/** Undoes and redoes from the fields of the slide editor. */
export function replayFromFields(
  deck: SlideBox['deck'],
  event: KeyboardEvent,
): void {
  if (
    deck.readOnly ||
    hasPropertyDraft(event.target) ||
    isComposing(event) ||
    event.altKey ||
    !(event.ctrlKey || event.metaKey)
  ) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  event.preventDefault();
  event.stopPropagation();
  deck.replay(key === 'y' || event.shiftKey ? 'redo' : 'undo');
}
