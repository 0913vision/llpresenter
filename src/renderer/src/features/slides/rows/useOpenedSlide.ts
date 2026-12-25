import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import {
  focusedSlide,
  selectAdded,
  selectInDeck,
  selectionOf,
  useDeckSelection,
  useTextFocus,
} from '../deckSelection';
import type {SlideDeck} from '../slideDeck';
import {slideRow} from '../surface/slideKeys';

/** Selection and focus when entering and leaving the large picture. */
export function useOpenedSlide({
  deck,
  tiles,
  root,
}: {
  readonly deck: SlideDeck;
  readonly tiles: readonly ShowTile[];
  readonly root: RefObject<HTMLElement | null>;
}) {
  const [opened, setOpened] = useState<{
    deck: string;
    id: SlideId;
    entry: 'view' | 'select' | 'type';
  } | null>(null);
  const selection = useDeckSelection(deck);
  const wanted = useTextFocus(deck.id);
  if (
    wanted?.surface === 'large' &&
    (opened?.id !== wanted.id || opened.deck !== deck.id)
  ) {
    setOpened({deck: deck.id, id: wanted.id, entry: 'view'});
  }
  const index =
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
    if (wanted !== null) return;
    const surface =
      root.current?.querySelector<HTMLElement>('[data-slide-surface]') ?? null;
    const selected = focusedSlide(deck, selectionOf(deck));
    (slideRow(surface, selected?.id) ?? surface)?.focus({
      preventScroll: true,
    });
  }, [deck, root, tile, wanted]);
  return {
    tile,
    index,
    entry: opened?.entry ?? 'view',
    openAdded: (id: SlideId, entry: 'select' | 'type'): void => {
      setOpened({deck: deck.id, id, entry});
    },
    open: (id: SlideId): void => {
      selectInDeck(deck, {type: 'click', id});
      setOpened({deck: deck.id, id, entry: 'view'});
    },
    close: (): void => {
      if (tile !== undefined) selectAdded(deck.id, [tile.slide.id]);
      setOpened(null);
    },
  };
}
