import {expect, it, vi} from 'vitest';
import {lyricsSlide} from '@fixtures/core/slides';
import {resetChosenLooks} from '@renderer/features/slides/inspector/changeSelected';
import type {SlideDeck} from '@renderer/features/slides/slideDeck';

const first = lyricsSlide(1, 'First', {boxOverrides: {a: {bold: true}}});
const second = lyricsSlide(2, 'Second', {
  elementFrames: {'theme:stage:a': {x: 1, y: 2, w: 300, h: 100}},
});
const third = lyricsSlide(3, 'Third', {boxOverrides: {b: {size: 50}}});
const slides = [first, second, third];

function mockDeck(readOnly = false) {
  return {
    id: 'deck',
    item: undefined,
    source: {kind: 'song', title: 'Song'} as const,
    slides,
    readOnly,
    canUndo: false,
    canRedo: false,
    edit: vi.fn<SlideDeck['edit']>(),
    replay: vi.fn(),
  };
}

it('resets the selection in one undo step and preserves the original snapshot', () => {
  const deck = mockDeck();
  const before = structuredClone(slides);
  resetChosenLooks({deck, chosen: [first, second]});
  expect(deck.edit).toHaveBeenCalledTimes(1);
  const [change, key] = deck.edit.mock.calls[0] ?? [];
  expect(key).toBeUndefined();
  expect(change?.(slides)).toStrictEqual([
    lyricsSlide(1, 'First'),
    lyricsSlide(2, 'Second'),
    third,
  ]);
  expect(slides).toStrictEqual(before);
});

it('skips history for a clean selection or a read-only deck', () => {
  const deck = mockDeck();
  resetChosenLooks({deck, chosen: [lyricsSlide(1, 'First')]});
  expect(deck.edit).not.toHaveBeenCalled();
  const locked = mockDeck(true);
  resetChosenLooks({deck: locked, chosen: [first]});
  expect(locked.edit).not.toHaveBeenCalled();
});
