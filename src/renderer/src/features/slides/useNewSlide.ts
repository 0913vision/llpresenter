import {useRef, type RefObject, type FocusEvent} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import {themeOfSlide} from '@core/theme';
import {useThemes} from '@renderer/platform/documents/themes';
import {useWindowShortcuts} from '@renderer/platform/shortcuts/windowShortcuts';
import {addReason, addSlide} from './deckCommands';
import {focusedSlide, focusText, selectionOf} from './deckSelection';
import {firstShownBox} from './rows/slideColumns';
import {useSlideSurfaceMode} from './rows/SlideSurfaceView';
import type {SlideDeck} from './slideDeck';

/** Keeps the current view when the shortcut, button or menu adds a slide. */
export function useNewSlide(
  deck: SlideDeck,
  root: RefObject<HTMLElement | null>,
  openLarge: ((id: SlideId, entry: 'select' | 'type') => void) | undefined,
) {
  const mode = useSlideSurfaceMode();
  const buttonText = useRef<string | undefined>(undefined);
  const notes = (target: EventTarget | null): target is HTMLTextAreaElement =>
    target instanceof HTMLTextAreaElement &&
    target.dataset['slideNotes'] === deck.id;
  const textId = (target: EventTarget | null): string | undefined => {
    if (notes(target)) return focusedSlide(deck, selectionOf(deck))?.id;
    if (target instanceof HTMLElement && root.current?.contains(target)) {
      return target.dataset['slideField'];
    }
    return undefined;
  };
  const insert = (target: EventTarget | null, at?: number): void => {
    if (addReason(deck) !== undefined) return;
    const id = textId(target) ?? buttonText.current;
    if (notes(target)) target.blur();
    const slide = addSlide(deck, {at, textId: id});
    if (slide === undefined) return;
    if (openLarge !== undefined) {
      openLarge(
        slide.id,
        target instanceof HTMLTextAreaElement &&
          target.dataset['slideField'] !== undefined
          ? 'type'
          : 'select',
      );
      return;
    }
    if (mode === 'grid') {
      root.current
        ?.querySelector<HTMLElement>('[data-slide-surface]')
        ?.focus({preventScroll: true});
      return;
    }
    const box = firstShownBox(themeOfSlide(useThemes.getState().themes, slide));
    if (box !== undefined) focusText(deck.id, {id: slide.id, box, at: 0});
  };
  useWindowShortcuts([
    {
      id: 'editor.newSlide',
      context: 'song',
      when: event =>
        !event.isComposing &&
        (notes(event.target) ||
          (event.target instanceof Node &&
            root.current?.contains(event.target) === true)),
      unavailable: () => addReason(deck),
      run: event => insert(event.target),
    },
  ]);
  return {
    addAt: (at: number | undefined) => insert(null, at),
    button: {
      onFocus: (event: FocusEvent<HTMLButtonElement>) => {
        buttonText.current = textId(event.relatedTarget);
      },
      onBlur: () => {
        buttonText.current = undefined;
      },
      onClick: () => insert(document.activeElement),
    },
  };
}
