import * as v from 'valibot';
import {expect, it} from 'vitest';
import {slideSchema} from '@core/schema/slides/slide';
import {layerSchemas} from '@core/schema/live/liveState';
import {shownText} from '@fixtures/core/liveSlide';
import {lyricsSlide} from '@fixtures/core/slides';

const frame = {x: -2, y: 90, w: 850, h: 120};

it('accepts existing slides and round-trips a box override in the slide and live layer', () => {
  const slide = lyricsSlide(1, 'Lyrics');
  const boxOverrides = {
    가사: {frame, bold: false, color: '#ABCDEF', size: 72, align: 'right'},
  };
  expect(v.parse(slideSchema, slide)).toEqual(slide);
  expect(v.parse(slideSchema, {...slide, boxOverrides})).toMatchObject({
    boxOverrides,
  });
  expect(
    v.parse(layerSchemas.slide, {
      itemId: 'item',
      position: 0,
      ...shownText('Lyrics'),
      next: null,
      boxOverrides,
    }),
  ).toMatchObject({boxOverrides});
});

it.each([
  {가사: {frame: {...frame, h: 0}}},
  {가사: {frame: {...frame, x: Infinity}}},
  {가사: {frame: {x: 0, y: 0, w: 1}}},
  {가사: {bold: 700}},
  {가사: {color: '#DEF'}},
  {가사: {size: 401}},
  {가사: {size: 11}},
  {가사: {align: 'justify'}},
  {'{가사}': {bold: true}},
  {'': {bold: true}},
  Object.fromEntries(
    Array.from({length: 13}, (_, index) => [`Box ${index}`, {bold: true}]),
  ),
  [],
])('rejects invalid box overrides %#', boxOverrides => {
  expect(
    v.safeParse(slideSchema, {...lyricsSlide(1, 'Lyrics'), boxOverrides})
      .success,
  ).toBe(false);
  expect(
    v.safeParse(layerSchemas.slide, {
      itemId: 'item',
      position: 0,
      ...shownText('Lyrics'),
      next: null,
      boxOverrides,
    }).success,
  ).toBe(false);
});
