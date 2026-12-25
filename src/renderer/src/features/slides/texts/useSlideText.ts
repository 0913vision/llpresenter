import {normalizeSlideText} from '@core/common/slideText';
import {useRef, type KeyboardEvent} from 'react';
import {changeSlides, ownText, takesManyRows, withOwnText} from '@core/slides';
import {isComposing} from '@renderer/ui/fields/ime';
import {useTypedValue} from '@renderer/ui/fields/typedValue';
import type {SlideBox} from './SlideTextArea';
import {useFieldHistory} from './useFieldHistory';

/** The text of a slide box and the shared path for edits from its fields. */
export function useSlideText(
  place: SlideBox,
  surface: 'list' | 'large' | 'inspector',
) {
  const {
    deck,
    tile: {slide},
    theme,
    box,
  } = place;
  const input = useRef<HTMLTextAreaElement>(null);
  const value = normalizeSlideText(ownText(slide, box));
  const many = takesManyRows(theme, box);
  const shown = useTypedValue(input, value);
  const history = useFieldHistory(input, deck.id, {id: slide.id, box, surface});
  return {
    attributes: history.attributes,
    input,
    value,
    many,
    initial: shown.initial,
    write: (text: string, separate = false): void => {
      const clean = normalizeSlideText(text);
      const own = many ? clean : clean.replace(/\s*\n\s*/gu, ' ');
      if (clean !== text && input.current) {
        const field = input.current;
        const at = normalizeSlideText(text.slice(0, field.selectionEnd)).length;
        field.setRangeText(clean, 0, text.length, 'end');
        field.setSelectionRange(at, at);
      }
      const positions = history.positions();
      deck.edit(
        slides =>
          changeSlides(slides, new Set([slide.id]), entry =>
            withOwnText(entry, box, own),
          ),
        separate ? undefined : `text:${surface}:${slide.id}:${box}`,
        positions,
      );
      shown.typed(clean);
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
