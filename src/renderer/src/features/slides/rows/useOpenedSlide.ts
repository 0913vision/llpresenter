import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import {
  focusedSlide,
  selectAdded,
  selectInDeck,
  selectionOf,
  useDeckSelection,
} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import {slideRow} from '../surface/slideKeys';

/** Selection and focus when entering and leaving the large picture. */
export function useOpenedSlide({
  deck,
  tiles,
  grid,
  root,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  readonly grid: boolean;
  readonly root: RefObject<HTMLElement | null>;
}) {
  const [opened, setOpened] = useState<{deck: string; id: SlideId} | null>(
    null,
  );
  const selection = useDeckSelection(deck);
  const index =
    grid &&
    opened?.deck === deck.id &&
    selection.ids.size === 1 &&
    selection.ids.has(opened.id)
      ? tiles.findIndex(tile => tile.slide.id === opened.id)
      : -1;
  const tile = tiles[index];
  const wasLarge = useRef(false);
  useLayoutEffect(() => {
    const restore = wasLarge.current && tile === undefined;
    wasLarge.current = tile !== undefined;
    if (!restore) return;
    setOpened(null);
    const surface =
      root.current?.querySelector<HTMLElement>('[data-slide-surface]') ?? null;
    const selected = focusedSlide(deck, selectionOf(deck));
    (grid ? (slideRow(surface, selected?.id) ?? surface) : surface)?.focus({
      preventScroll: true,
    });
  }, [deck, grid, root, tile]);
  return {
    tile,
    index,
    open: (id: SlideId): void => {
      selectInDeck(deck, {type: 'click', id});
      setOpened({deck: deck.id, id});
    },
    close: (): void => {
      if (tile !== undefined) selectAdded(deck.id, [tile.slide.id]);
      setOpened(null);
    },
  };
}
