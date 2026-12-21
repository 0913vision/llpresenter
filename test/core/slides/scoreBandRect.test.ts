import {expect, it} from 'vitest';
import {mapScoreBandRect, scoreBandRectOf} from '@core/slides';
import {lyricsSlide} from '@fixtures/core/slides';

const frame = {x: 0.1, y: 0.2, width: 0.5, height: 0.5};
const full = {x: 0, y: 0, width: 1, height: 1};
const band = {x: 0.2, y: 0.3, width: 0.6, height: 0.1};

it('maps an original band through an offset and scaled picture', () => {
  const mapped = mapScoreBandRect(band, {frame, crop: full});
  expect(mapped?.x).toBeCloseTo(0.2);
  expect(mapped?.y).toBeCloseTo(0.35);
  expect(mapped?.width).toBeCloseTo(0.3);
  expect(mapped?.height).toBeCloseTo(0.05);
});

it('maps through crop and clips a partly visible band', () => {
  const crop = {x: 0.3, y: 0.2, width: 0.5, height: 0.5};
  const mapped = mapScoreBandRect(band, {frame, crop});
  expect(mapped?.x).toBeCloseTo(0.1);
  expect(mapped?.y).toBeCloseTo(0.3);
  expect(mapped?.width).toBeCloseTo(0.5);
  expect(mapped?.height).toBeCloseTo(0.1);
  expect(mapScoreBandRect(band, {frame, crop: {...crop, y: 0.6}})).toBeNull();
});

it('uses only the corresponding stored rectangle and falls back for absent or mismatched data', () => {
  const slide = lyricsSlide(1, 'a\nb', {scoreBandRects: [band, null]});
  expect(scoreBandRectOf(slide, 0)).toEqual(band);
  expect(scoreBandRectOf(slide, 1)).toBeNull();
  expect(scoreBandRectOf(slide, 2)).toBeNull();
  expect(scoreBandRectOf(lyricsSlide(2, 'a'), 0)).toBeNull();
  expect(scoreBandRectOf({...slide, texts: {가사: 'a'}}, 0)).toBeNull();
});
