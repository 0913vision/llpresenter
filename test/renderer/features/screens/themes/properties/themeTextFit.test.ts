import {BUILT_IN_THEMES} from '@core/theme/builtIn/index';
import {describe, expect, it} from 'vitest';
import {
  fitAfter,
  sizeSteps,
  resizeText,
  stepProblem,
} from '@renderer/features/screens/themes/properties/themeTextFit';

describe('sizeSteps', () => {
  it('keeps the typed sizes largest first, each once, since the first that fits is drawn', () => {
    expect(sizeSteps('60, 80, 70, 80', 120)).toEqual([80, 70, 60]);
  });

  it('takes only font sizes, at most 8, and none from an empty field', () => {
    expect(sizeSteps('500, 90, 8, 글자, , 72.5', 120)).toEqual([90, 72.5]);
    expect(sizeSteps('20, 30, 40, 50, 60, 70, 80, 90, 100, 110', 120)).toEqual([
      110, 100, 90, 80, 70, 60, 50, 40,
    ]);
    expect(sizeSteps('', 120)).toBeUndefined();
    expect(sizeSteps(' , 3', 120)).toBeUndefined();
  });
});

it('rejects equal steps and accepts smaller steps', () => {
  expect(stepProblem('48, 57', 57)).toBeDefined();
  expect(stepProblem('48, 56', 57)).toBeUndefined();
});

it('does not revive a hidden legacy step when raising the size', () => {
  const screen = BUILT_IN_THEMES[0]?.screens.audience;
  if (screen?.mode !== 'own') throw new Error('No screen');
  const text = screen.elements.find(element => element.kind === 'text');
  if (text?.kind !== 'text') throw new Error('No text');
  const legacy = {
    ...text,
    style: {...text.style, size: 57},
    fit: {sizes: [57, 48], rows: 3},
  };
  expect(resizeText(legacy, 70).fit).toEqual({sizes: [48], rows: 3});
  expect(resizeText(legacy, 48).fit).toEqual({rows: 3});
});

describe('fitAfter', () => {
  it('adds and changes settings, and leaves out the ones turned off', () => {
    expect(fitAfter(undefined, {rows: 2})).toEqual({rows: 2});
    expect(fitAfter({rows: 2, keepRows: true}, {keepRows: false})).toEqual({
      rows: 2,
    });
    expect(fitAfter({rows: 2}, {sizes: [90, 80], min: undefined})).toEqual({
      rows: 2,
      sizes: [90, 80],
    });
  });

  it('gives no settings once the last one is turned off', () => {
    expect(fitAfter({together: true}, {together: false})).toBeUndefined();
    expect(fitAfter({sizes: [90]}, {sizes: undefined})).toBeUndefined();
  });
});
