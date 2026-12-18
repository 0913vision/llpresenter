import {shownText} from '@fixtures/core/liveSlide';
import {describe, expect, it} from 'vitest';
import {hasSomethingToClear} from '@core/live/clear';
import {themeOutput, themeWithPicture} from '@fixtures/core/themeOutput';
import {emptyLayers} from '@core/schema/live/live';

const slide = {itemId: 'song', position: 0, ...shownText(['가사'])};

describe('hasSomethingToClear', () => {
  it('checks one layer, and any layer for all', () => {
    const layers = {...emptyLayers(), slide};

    expect(hasSomethingToClear({layers}, 'slide')).toBe(true);
    expect(hasSomethingToClear({layers}, 'media')).toBe(false);
    expect(hasSomethingToClear({layers}, 'all')).toBe(true);
    expect(hasSomethingToClear({layers: emptyLayers()}, 'all')).toBe(false);
  });

  it('includes a stage message in message and all clears only', () => {
    const state = {layers: emptyLayers(), stageMessage: 'Stage cue'};
    expect(hasSomethingToClear(state, 'message')).toBe(true);
    expect(hasSomethingToClear(state, 'all')).toBe(true);
    expect(hasSomethingToClear(state, 'slide')).toBe(false);
    expect(hasSomethingToClear({...state, stageMessage: null}, 'message')).toBe(
      false,
    );
  });
});

it('makes theme pictures clearable as media without a populated layer', () => {
  const state = {
    layers: emptyLayers(),
    themeOutput: themeOutput(undefined, {theme: themeWithPicture()}),
  };
  expect(hasSomethingToClear(state, 'media')).toBe(true);
  expect(hasSomethingToClear(state, 'slide')).toBe(false);
  expect(
    hasSomethingToClear({...state, themePicturesCleared: true}, 'media'),
  ).toBe(false);
});
