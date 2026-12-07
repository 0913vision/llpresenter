import * as v from 'valibot';
import {expect, it} from 'vitest';
import {SLIDE_LIMITS, slideSchema} from '@core/schema/slides/slide';
import {layerSchemas} from '@core/schema/live/liveState';
import {shownText} from '@fixtures/core/liveSlide';
import {lyricsSlide} from '@fixtures/core/slides';

const frame = {x: -2, y: 90, w: 850, h: 120};
const slide = lyricsSlide(1, 'Lyrics');

function keyOf(index: number): string {
  return `${slide.theme}:audience:00000000-0000-4000-9000-${String(index).padStart(12, '0')}`;
}

it('preserves an object frame in the slide file and the live message', () => {
  const elementFrames = {[keyOf(1)]: frame};
  expect(v.parse(slideSchema, {...slide, elementFrames}).elementFrames).toEqual(
    elementFrames,
  );
  expect(
    v.parse(layerSchemas.slide, {
      itemId: 'item',
      position: 0,
      ...shownText('Lyrics'),
      next: null,
      elementFrames,
    }).elementFrames,
  ).toEqual(elementFrames);
});

it.each([
  {bad: frame},
  {[keyOf(1)]: {...frame, w: 0}},
  Object.fromEntries(
    Array.from({length: SLIDE_LIMITS.elementFrames + 1}, (_, at) => [
      keyOf(at),
      frame,
    ]),
  ),
])('rejects invalid object frames %#', elementFrames => {
  expect(v.safeParse(slideSchema, {...slide, elementFrames}).success).toBe(
    false,
  );
  expect(
    v.safeParse(layerSchemas.slide, {
      itemId: 'item',
      position: 0,
      ...shownText('Lyrics'),
      next: null,
      elementFrames,
    }).success,
  ).toBe(false);
});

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
