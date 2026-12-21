import * as v from 'valibot';
import {expect, it} from 'vitest';
import {SCORE_BAND_RECT_LIMIT} from '@core/schema/songs/scoreBandRect';
import {SLIDE_LIMITS, slideSchema} from '@core/schema/slides/slide';
import {lyricsSlide} from '@fixtures/core/slides';

it('accepts older slides and keeps bounded score metadata', () => {
  const old = lyricsSlide(1, '가나');
  expect(v.parse(slideSchema, old)).toEqual(old);
  const slide = {
    ...old,
    scorePicture: 'a'.repeat(64),
    scoreReading: {text: '가다', checked: false},
  };
  expect(v.parse(slideSchema, slide)).toEqual(slide);
});

it.each([
  {scoreReading: {text: 'x'.repeat(SLIDE_LIMITS.text + 1), checked: false}},
  {scoreReading: {text: 'x', checked: 'yes'}},
  {scoreReading: {text: 'x'}},
  {scorePicture: 'invalid'},
])('rejects invalid score metadata', fields => {
  expect(
    v.safeParse(slideSchema, {...lyricsSlide(1, '가나'), ...fields}).success,
  ).toBe(false);
});

it('accepts bounded band rectangles and missing individual rectangles', () => {
  const slide = lyricsSlide(1, 'a\nb', {
    scoreBandRects: [{x: 0.1, y: 0.2, width: 0.5, height: 0.1}, null],
  });
  expect(v.parse(slideSchema, slide)).toEqual(slide);
});

it.each([
  {rect: [{x: -0.1, y: 0.2, width: 0.5, height: 0.1}]},
  {rect: [{x: 0.7, y: 0.2, width: 0.5, height: 0.1}]},
  {rect: [{x: 0.1, y: 0.2, width: 0, height: 0.1}]},
  {rect: Array.from({length: SCORE_BAND_RECT_LIMIT + 1}, () => null)},
])('rejects invalid or oversized band rectangles', ({rect}) => {
  expect(
    v.safeParse(slideSchema, {...lyricsSlide(1, 'a'), scoreBandRects: rect})
      .success,
  ).toBe(false);
});
