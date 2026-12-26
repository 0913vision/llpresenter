import {useLayoutEffect, useRef, useState, type RefObject} from 'react';
import type {SlideId} from '@core/schema/common/ids';
import type {ShowTile} from '@core/schema/services/showService';
import {
  focusText,
  focusedSlide,
  selectAdded,
  selectInDeck,
  selectionOf,
  useDeckSelection,
  useTextFocus,
} from '../deckSelection';
import {adjacentSlide} from '@core/slides';
import {useThemes} from '@renderer/platform/documents/themes';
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
  const themes = useThemes(state => state.themes);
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
  function open(id: SlideId): void {
    selectInDeck(deck, {type: 'click', id});
    setOpened({deck: deck.id, id, entry: 'view'});
  }
  function navigate(id: SlideId): void {
    const active = document.activeElement;
    const field =
      active instanceof HTMLTextAreaElement &&
      active.dataset['fieldSurface'] === 'large'
        ? active
        : undefined;
    if (id === tile?.slide.id) {
      if (field === undefined) {
        root.current
          ?.querySelector<HTMLElement>('[data-slide-surface]:not([inert] *)')
          ?.focus({preventScroll: true});
      }
      return;
    }
    const box = field?.dataset['slideBox'];
    if (field !== undefined && box !== undefined) {
      focusText(deck.id, {id, box, at: field.selectionStart, surface: 'large'});
    } else {
      open(id);
    }
  }
  const previous =
    tile && adjacentSlide(deck.slides, tile.slide.id, {direction: -1, themes});
  const next =
    tile && adjacentSlide(deck.slides, tile.slide.id, {direction: 1, themes});
  return {
    previous,
    next,
    navigate,
    open,
    advance: (direction: -1 | 1): void => {
      const id = direction === -1 ? previous : next;
      if (id !== undefined) navigate(id);
    },
    tile,
    index,
    entry: opened?.entry ?? 'view',
    openAdded: (id: SlideId, entry: 'select' | 'type'): void => {
      setOpened({deck: deck.id, id, entry});
    },
    close: (): void => {
      if (tile !== undefined) selectAdded(deck.id, [tile.slide.id]);
      setOpened(null);
    },
  };
}
