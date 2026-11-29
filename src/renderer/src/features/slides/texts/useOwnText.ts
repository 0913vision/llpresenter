import {create} from 'zustand';
import type {SlideId, ThemeId} from '@core/schema/common/ids';
import {ownText} from '@core/slides';
import {setOwnText} from './deckTexts';
import type {SlideBox} from './SlideTextArea';

interface OpenBoxes {
  readonly theme: ThemeId;
  readonly boxes: ReadonlySet<string>;
}

type OpenSlides = ReadonlyMap<SlideId, OpenBoxes>;

const useOpen = create<{
  readonly decks: ReadonlyMap<string, OpenSlides>;
}>(() => ({decks: new Map()}));

/** Boxes kept unlocked even when their own text is empty. */
export function useOpenBoxes(deckId: string, slideId: SlideId, theme: ThemeId) {
  return useOpen(view => {
    const slide = view.decks.get(deckId)?.get(slideId);
    return slide?.theme === theme ? slide.boxes : undefined;
  });
}

/** Drops the temporary unlocks when their editor closes. */
export function forgetOpenBoxes(deckId: string): void {
  const decks = new Map(useOpen.getState().decks);
  if (decks.delete(deckId)) useOpen.setState({decks});
}

function setOpen(place: SlideBox, on: boolean): void {
  const {
    deck,
    tile: {slide},
    box,
  } = place;
  const decks = new Map(useOpen.getState().decks);
  const previous = decks.get(deck.id);
  const slides = new Map(
    deck.slides.flatMap(entry => {
      const kept = previous?.get(entry.id);
      return kept?.theme === entry.theme ? [[entry.id, kept] as const] : [];
    }),
  );
  const before = slides.get(slide.id);
  const boxes = new Set(before?.boxes);
  if (on) boxes.add(box);
  else boxes.delete(box);
  if (boxes.size === 0) slides.delete(slide.id);
  else slides.set(slide.id, {theme: slide.theme, boxes});
  decks.set(deck.id, slides);
  useOpen.setState({decks});
}

/** Keeps an existing override editable when its last character is removed. */
export function keepOwnTextOpen(place: SlideBox): void {
  setOpen(place, true);
}

/** Whether a box that fills itself has a text of its own, and the switch. */
export interface OwnText {
  readonly on: boolean;
  readonly disabled: boolean;
  readonly set: (on: boolean) => void;
}

/**
 * Whether a slide keeps its own text in a box instead of the text that flows in
 * from the slides around it, and the call that switches it.
 */
export function useOwnText(
  place: SlideBox,
): OwnText & {readonly unlocked: boolean} {
  const {deck, tile, theme, box} = place;
  const {slide} = tile;
  const unlocked =
    useOpenBoxes(deck.id, slide.id, slide.theme)?.has(box) ?? false;
  return {
    on: ownText(slide, box) !== '' || unlocked,
    unlocked,
    disabled: deck.readOnly,
    set: on => {
      setOpen(place, on);
      setOwnText(deck, {tile, theme, box}, on);
    },
  };
}
