import type {Slide} from '@core/schema/slides/slide';
import {changeSlides, resetSlideLook, hasSlideLook} from '@core/slides';
import {selectionOf} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';

/** Changes every selected slide of a deck. */
export function changeSelected(
  deck: SlideDeck,
  change: (slide: Slide) => Slide,
): void {
  const {ids} = selectionOf(deck);
  deck.edit(slides => changeSlides(slides, ids, change));
}

/** The slides a property row is about. */
export interface ChosenSlides {
  readonly deck: SlideDeck;
  readonly chosen: readonly Slide[];
}

/** Resets the chosen slides in a single history step. */
export function resetChosenLooks({deck, chosen}: ChosenSlides): void {
  if (deck.readOnly || !chosen.some(hasSlideLook)) return;
  const ids = new Set(chosen.map(slide => slide.id));
  deck.edit(slides => changeSlides(slides, ids, resetSlideLook));
}
