import {create} from 'zustand';
import type {SlideId} from '@core/schema/common/ids';
import type {SlideBoxOverride} from '@core/schema/slides/slide';
import {changeSlides, resetBoxOverride, withBoxOverride} from '@core/slides';
import type {SlideDeck} from '../slideDeck';

interface SelectedSlideBox {
  readonly deckId: string;
  readonly slideId: SlideId;
  readonly elementId: string;
}

/** The box that the large slide and its inspector share. */
export const useSlideBoxSelection = create<{
  readonly box: SelectedSlideBox | null;
}>(() => ({box: null}));

/** Applies one box edit through the deck's ordinary save and history path. */
export function editSlideBox(
  deck: SlideDeck,
  box: {readonly slideId: SlideId; readonly name: string},
  change: SlideBoxOverride | null,
): void {
  if (deck.readOnly) return;
  deck.edit(slides =>
    changeSlides(slides, new Set([box.slideId]), slide =>
      change === null
        ? resetBoxOverride(slide, box.name)
        : withBoxOverride(slide, box.name, change),
    ),
  );
}
