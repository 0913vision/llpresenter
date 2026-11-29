import {expect, it} from 'vitest';
import {adjacentSlide} from '@core/slides';
import {lyricsSlide, slideId, slideOf} from '@fixtures/core/slides';
import {themes} from '@fixtures/core/themeOutput';

it('moves to the next or previous slide past title cards', () => {
  const slides = [
    lyricsSlide(1, 'First'),
    slideOf(2, 'title'),
    slideOf(3, 'title'),
    lyricsSlide(4, 'Last'),
    slideOf(5, 'title'),
  ];
  const loaded = themes();
  expect(
    adjacentSlide(slides, slideId(1), {direction: 1, themes: loaded}),
  ).toBe(slideId(4));
  expect(
    adjacentSlide(slides, slideId(4), {direction: -1, themes: loaded}),
  ).toBe(slideId(1));
  expect(
    adjacentSlide(slides, slideId(4), {direction: 1, themes: loaded}),
  ).toBeUndefined();
  expect(
    adjacentSlide(slides, slideId(9), {direction: 1, themes: loaded}),
  ).toBeUndefined();
});
