import {create} from 'zustand';
import type {Alignment} from '@core/canvas';
import type {SlideId} from '@core/schema/common/ids';
import type {SlideBoxOverride} from '@core/schema/slides/slide';
import {
  changeSlides,
  resetBoxOverride,
  resetElementFrame,
  withBoxOverride,
} from '@core/slides';
import type {SlideDeck} from '../slideDeck';

interface SelectedSlideBox {
  readonly deckId: string;
  readonly slideId: SlideId;
  readonly elementId: string;
}

/** The box that the large slide and its inspector share. */
export const useSlideBoxSelection = create<{
  readonly box: SelectedSlideBox | null;
  readonly fit: {
    readonly deckId: string;
    readonly slideId: SlideId;
    readonly name: string;
    readonly size: number;
    readonly audience: boolean;
  } | null;
  readonly arrangement: {
    readonly deckId: string;
    readonly slideId: SlideId;
    readonly count: number;
    readonly limitReached: boolean;
    readonly align: (command: Alignment) => void;
  } | null;
}>(() => ({box: null, arrangement: null, fit: null}));

/** Applies a box edit through the deck's ordinary save and history path. */
export function editSlideBox(
  deck: SlideDeck,
  {
    slideId,
    name,
    undoKey,
    frameKey,
  }: {
    readonly slideId: SlideId;
    readonly name: string;
    readonly undoKey?: string | undefined;
    readonly frameKey?: string | undefined;
  },
  change: SlideBoxOverride | null,
): void {
  if (deck.readOnly) return;
  deck.edit(
    slides =>
      changeSlides(slides, new Set([slideId]), slide =>
        change === null
          ? resetBoxOverride(
              frameKey === undefined
                ? slide
                : resetElementFrame(slide, frameKey),
              name,
            )
          : withBoxOverride(slide, name, change),
      ),
    undoKey,
  );
}
