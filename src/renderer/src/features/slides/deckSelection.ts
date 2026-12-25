import {recordSelection, type ListSelection} from '@core/common/undoHistory';
import {createSlideId, type SlideId} from '@core/schema/common/ids';
import {useMemo} from 'react';
import {create} from 'zustand';
import type {Slide} from '@core/schema/slides/slide';
import {
  emptySlideSelection,
  selectSlideList,
  type SlideListSelection,
  type SlideSelectionAction,
} from '@core/slides';

/** The selected slides of a deck. */
export type DeckSelection = SlideListSelection<SlideId>;

/** Where the caret goes once the field of a slide is there. */
export interface TextFocus {
  readonly id: SlideId;
  readonly box: string;
  readonly at: number;
  readonly surface?: Exclude<
    NonNullable<ListSelection['field']>['surface'],
    'title'
  >;
}

interface TitleFocus {
  readonly surface: 'title';
  readonly at: number;
  readonly id?: undefined;
  readonly box: string;
}

interface View {
  readonly opening: string | null;
  readonly deckId: string | null;
  readonly selection: DeckSelection;
  readonly focus: TextFocus | TitleFocus | null;
  /** Grows with every edit whose new slides should come into view. */
  readonly reveal: number;
}

/** The selected slides, shared by the list of slides and their panel. */
const useView = create<View>(() => ({
  opening: null,
  deckId: null,
  selection: emptySlideSelection(),
  focus: null,
  reveal: 0,
}));

interface Deck {
  readonly id: string;
  readonly slides: readonly Slide[];
}

function idsOf(deck: Deck): readonly SlideId[] {
  return deck.slides.map(slide => slide.id);
}

/** The selection of a deck: its first slide until something is selected. */
function selectionIn(deck: Deck, view: View): DeckSelection {
  const ids = idsOf(deck);
  const first = ids[0];
  const start =
    first === undefined
      ? emptySlideSelection<SlideId>()
      : selectSlideList(ids, emptySlideSelection<SlideId>(), {
          type: 'click',
          id: first,
        });
  if (view.deckId !== deck.id) return start;
  const {selection} = view;
  const known = new Set(ids);
  const kept = [...selection.ids].filter(id => known.has(id));
  if (kept.length === selection.ids.size) {
    return selection.caret !== null && selection.caret > ids.length
      ? {...selection, caret: ids.length}
      : selection;
  }
  return kept.length === 0 ? start : {...selection, ids: new Set(kept)};
}

/**
 * The selection of `deck`: its first slide until something is selected, and
 * without slides that are gone.
 */
export function selectionOf(deck: Deck): DeckSelection {
  return selectionIn(deck, useView.getState());
}

/** selectionOf as a hook, drawn again when the selection changes. */
export function useDeckSelection(deck: Deck): DeckSelection {
  const view = useView();
  return useMemo(() => selectionIn(deck, view), [deck, view]);
}

/** Where the caret goes once the field of a slide is drawn, or null. */
export function useTextFocus(deckId: string): TextFocus | TitleFocus | null {
  return useView(view => (view.deckId === deckId ? view.focus : null));
}

/**
 * A number that grows with every edit whose new slides should come into view.
 */
export function useReveal(): number {
  return useView(view => view.reveal);
}

/**
 * Applies a selection action to the slides of `deck` and drops the text focus.
 */
export function selectInDeck(
  deck: Deck,
  action: SlideSelectionAction<SlideId>,
): void {
  useView.setState({
    deckId: deck.id,
    selection: selectSlideList(idsOf(deck), selectionOf(deck), action),
    focus: null,
  });
}

/** Selects slides that an edit makes, once they are there. */
export function selectAdded(
  deckId: string,
  ids: readonly SlideId[],
  focused?: SlideId,
): void {
  const last = focused ?? ids.at(-1);
  if (last === undefined) return;
  useView.setState(view => ({
    deckId,
    selection: {
      ids: new Set(ids),
      anchor: {kind: 'slide', id: ids[0] ?? last},
      focus: {kind: 'slide', id: last},
      caret: null,
    },
    focus: null,
    reveal: view.reveal + 1,
  }));
}

export function deckSelection(deck: Deck): ListSelection {
  const selection = selectionOf(deck);
  return recordSelection(
    deck.slides,
    selection.ids,
    focusedSlide(deck, selection)?.id,
  );
}

function heldField(
  deckId: string,
  slides: ReadonlyArray<{readonly id: string}>,
): TextFocus | TitleFocus | undefined {
  const field = document.activeElement;
  if (!(
    field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
  )) {
    return undefined;
  }
  if (field.dataset['fieldDeck'] !== deckId) return undefined;
  const {slideField, slideBox, fieldSurface} = field.dataset;
  if (fieldSurface === 'title') {
    return {
      box: '',
      surface: 'title',
      at: field.selectionStart ?? 0,
    };
  }
  if (
    slideField === undefined ||
    !slides.some(slide => slide.id === slideField)
  ) {
    return undefined;
  }
  if (
    fieldSurface !== 'list' &&
    fieldSurface !== 'large' &&
    fieldSurface !== 'inspector' &&
    fieldSurface !== 'notes'
  ) {
    return undefined;
  }
  return {
    id: createSlideId(slideField),
    box: slideBox ?? '',
    surface: fieldSurface,
    at: field.selectionStart ?? 0,
  };
}

export function restoreDeckSelection(
  deckId: string,
  selection: ListSelection,
  slides: ReadonlyArray<{readonly id: string}> = [],
): void {
  const {field, focus} = selection;
  const target =
    field === undefined
      ? heldField(deckId, slides)
      : field.surface === 'title'
        ? {...field, surface: 'title' as const}
        : focus === undefined
          ? undefined
          : {...field, surface: field.surface, id: createSlideId(focus)};
  if (target !== undefined) {
    if (target.id === undefined) {
      useView.setState({deckId, focus: target});
    } else if (
      target.surface === 'notes' &&
      selection.ids.includes(target.id)
    ) {
      selectAdded(deckId, selection.ids.map(createSlideId), target.id);
      useView.setState({focus: target});
    } else {
      focusText(deckId, target);
    }
    return;
  }
  selectAdded(
    deckId,
    selection.ids.map(createSlideId),
    selection.focus === undefined ? undefined : createSlideId(selection.focus),
  );
  const {reveal} = useView.getState();
  requestAnimationFrame(() => {
    if (
      useView.getState().deckId === deckId &&
      useView.getState().reveal === reveal
    ) {
      focusSlides();
    }
  });
}

/** Puts the caret in the text of a slide. */
export function focusText(deckId: string, focus: TextFocus): void {
  selectAdded(deckId, [focus.id]);
  useView.setState({focus});
}

/** Drops the request to put the caret in a slide's field. */
export function clearTextFocus(): void {
  useView.setState({focus: null});
}

/** Selects one slide of a deck by its place before the deck is shown. */
export function openDeckAt(
  deckId: string,
  id: SlideId | undefined,
  mode: 'edit' | 'preview' = 'edit',
): void {
  if (id !== undefined) selectAdded(deckId, [id]);
  if (mode === 'edit') requestSlideFocus(deckId);
  else useView.setState({opening: null});
}

/** Return the keyboard to the chosen slide once the surface has drawn. */
export function requestSlideFocus(deckId: string): void {
  useView.setState({opening: deckId});
}

/** Only the surface of the requested deck can take its opening focus. */
export function useOpeningFocus(deckId: string): boolean {
  return useView(view => view.opening === deckId);
}

export function takeOpeningFocus(deckId: string): boolean {
  if (useView.getState().opening !== deckId) return false;
  useView.setState({opening: null});
  return true;
}

/** The slides that are selected, in their order. */
export function selectedSlides(
  deck: Deck,
  selection: DeckSelection,
): readonly Slide[] {
  return deck.slides.filter(slide => selection.ids.has(slide.id));
}

/** The slide that single edits go to. */
export function focusedSlide(
  deck: Deck,
  selection: DeckSelection,
): Slide | undefined {
  const focus = selection.focus;
  const own =
    focus?.kind === 'slide'
      ? deck.slides.find(slide => slide.id === focus.id)
      : undefined;
  return own ?? selectedSlides(deck, selection)[0];
}

/** Puts the focus on the slides of the editor, from a field beside them. */
export function focusSlides(): void {
  [...document.querySelectorAll<HTMLElement>('[data-slide-surface]')]
    .find(surface => surface.closest('[inert]') === null)
    ?.focus({preventScroll: true});
}
