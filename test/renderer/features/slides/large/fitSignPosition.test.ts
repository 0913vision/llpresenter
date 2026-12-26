import {expect, it} from 'vitest';
import {fitSignPosition} from '@renderer/features/slides/large/fitSignPosition';

const pane = {width: 500, height: 300};
const chip = {width: 48, height: 22, gap: 8};

it('centers the chip to the left when the gap fits exactly', () => {
  expect(fitSignPosition({x: 56, y: 200}, pane, chip)).toEqual({
    x: 0,
    y: 189,
  });
});

it('aligns below the corner when the left edge would clip the chip', () => {
  expect(fitSignPosition({x: 55, y: 270}, pane, chip)).toEqual({
    x: 55,
    y: 278,
  });
});

it('moves inside the lower-left corner when neither outside position fits', () => {
  expect(fitSignPosition({x: 0, y: 300}, pane, chip)).toEqual({
    x: 0,
    y: 270,
  });
});

it('keeps the whole chip in the pane at the bottom edge', () => {
  expect(fitSignPosition({x: 100, y: 300}, pane, chip)).toEqual({
    x: 44,
    y: 278,
  });
});
