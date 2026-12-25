import {liveSlideReason} from '@renderer/session/service/liveGuard';
import type {SlideId} from '@core/schema/common/ids';
import {SLIDE_LIMITS, type Slide} from '@core/schema/slides/slide';
import {
  insertSlides,
  moveSlides,
  pasteSlides,
  removeSlides,
  slideInsertionIndex,
  slideAfter,
  slidesOfText,
} from '@core/slides';
import {slideMaking} from '@renderer/platform/documents/themes';
import {NEWER_FILE_REASON} from '@renderer/platform/problemReasons';
import {
  selectAdded,
  selectedSlides,
  selectInDeck,
  selectionOf,
} from './deckSelection';
import {copySlides, slidesCopiedAs} from './slideClipboard';
import type {SlideDeck} from './slideDeck';

/** Why slides can't be added: the deck has as many slides as it may. */
export const FULL_REASON = '슬라이드 수가 제한을 넘었습니다.';
const NOTHING_SELECTED = '편집할 슬라이드를 선택하십시오.';

/** Why slides can't be added to a deck. */
export function addReason(deck: SlideDeck, count = 1): string | undefined {
  if (deck.readOnly) return NEWER_FILE_REASON;
  return deck.slides.length + count > SLIDE_LIMITS.slides
    ? FULL_REASON
    : undefined;
}

/** Why the selected slides can't be changed. */
export function selectionReason(deck: SlideDeck): string | undefined {
  if (deck.readOnly) return NEWER_FILE_REASON;
  return selectionOf(deck).ids.size === 0 ? NOTHING_SELECTED : undefined;
}

/** Why the selected slides can't be removed (삭제, 잘라내기): also when one is on the screens. */
export function removeReason(deck: SlideDeck): string | undefined {
  return (
    selectionReason(deck) ?? liveSlideReason(deck.id, selectionOf(deck).ids)
  );
}

/**
 * Why the selected slides can't be copied, or undefined when some are selected.
 */
export function copyReason(deck: SlideDeck): string | undefined {
  return selectionOf(deck).ids.size === 0 ? NOTHING_SELECTED : undefined;
}

function insertionIndex(deck: SlideDeck, textId?: string): number {
  return slideInsertionIndex(
    deck.slides.map(slide => slide.id),
    selectionOf(deck),
    textId,
  );
}

/** Puts slides in at a gap and selects them. */
export function addSlides(
  deck: SlideDeck,
  added: readonly Slide[],
  at = insertionIndex(deck),
): void {
  if (added.length === 0 || addReason(deck, added.length) !== undefined) return;
  const after = deck.slides[at - 1]?.id;
  const ids = added.map(slide => slide.id);
  deck.edit(
    slides => {
      const index =
        after === undefined
          ? Math.min(at, slides.length)
          : slides.findIndex(slide => slide.id === after) + 1;
      return insertSlides(slides, index, added);
    },
    undefined,
    {ids, focus: ids.at(-1)},
  );
  selectAdded(deck.id, ids);
}

/** Inserts and selects a new slide at an explicit place or the editor cursor. */
export function addSlide(
  deck: SlideDeck,
  {
    at,
    textId,
  }: {
    readonly at?: number | undefined;
    readonly textId?: string | undefined;
  } = {},
): Slide | undefined {
  if (addReason(deck) !== undefined) return;
  const index = at ?? insertionIndex(deck, textId);
  const slide = slideAfter(
    slideMaking(),
    deck.slides[index - 1],
    deck.source.kind,
  );
  addSlides(deck, [slide], index);
  return slide;
}

/** Puts a copy of the selected slides right after the last selected one. */
export function duplicateSelected(deck: SlideDeck): void {
  const chosen = selectedSlides(deck, selectionOf(deck));
  const last = chosen.at(-1);
  if (last === undefined) return;
  const {added} = pasteSlides([], 0, chosen);
  addSlides(
    deck,
    added,
    deck.slides.findIndex(slide => slide.id === last.id) + 1,
  );
}

/** The selected slides as clipboard text, or null when none is selected. */
export function copySelected(deck: SlideDeck): string | null {
  const chosen = selectedSlides(deck, selectionOf(deck));
  return chosen.length === 0 ? null : copySlides(chosen);
}

/**
 * Removes the selected slides and selects the next slide that stays, or the
 * last one; nothing happens in a read-only deck.
 */
export function deleteSelected(deck: SlideDeck): void {
  const {ids} = selectionOf(deck);
  if (ids.size === 0 || deck.readOnly) return;
  const last = deck.slides.findLastIndex(slide => ids.has(slide.id));
  const next =
    deck.slides.slice(last + 1).find(slide => !ids.has(slide.id)) ??
    deck.slides.findLast(slide => !ids.has(slide.id));
  deck.edit(slides => removeSlides(slides, ids), undefined, {
    ids: next === undefined ? [] : [next.id],
    focus: next?.id,
  });
  if (next === undefined) selectInDeck(deck, {type: 'clear'});
  else selectInDeck(deck, {type: 'click', id: next.id});
}

/** Puts in what a copied text stands for: the slides, or new ones of it. */
export function pasteInto(deck: SlideDeck, text: string): void {
  const own = slidesCopiedAs(text);
  const at = insertionIndex(deck);
  const added =
    own === undefined
      ? slidesOfText(slideMaking(), text, {
          before: deck.slides[at - 1],
          kind: deck.source.kind,
        })
      : pasteSlides([], 0, own).added;
  addSlides(deck, added, at);
}

/** Moves the selected slides to a gap of the list. */
export function moveSelected(deck: SlideDeck, gap: number): void {
  const {ids} = selectionOf(deck);
  const before = deck.slides.slice(gap).find(slide => !ids.has(slide.id))?.id;
  const moved = deck.slides.flatMap(slide =>
    ids.has(slide.id) ? [slide.id] : [],
  );
  deck.edit(
    slides =>
      moveSlides(
        slides,
        ids,
        before === undefined
          ? slides.length
          : slides.findIndex(slide => slide.id === before),
      ),
    undefined,
    {ids: moved, focus: moved.at(-1)},
  );
  selectAdded(deck.id, moved);
}

/** The slides an edit of the selection changes. */
export function selectedIds(deck: SlideDeck): ReadonlySet<SlideId> {
  return selectionOf(deck).ids;
}
