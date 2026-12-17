import {expect, it} from 'vitest';
import {clampTextAreaHeight} from '@core/common/textAreaHeight';

it.each([
  {requested: 147.6, viewport: 360, height: 148},
  {requested: 30, viewport: 360, height: 72},
  {requested: 400, viewport: 125.8, height: 125},
  {requested: 400, viewport: 50, height: 72},
  {requested: 40_000, viewport: 50_000, height: 32_768},
])(
  'shows $height px for a $requested px request in a $viewport px viewport',
  ({requested, viewport, height}) => {
    expect(clampTextAreaHeight(requested, viewport)).toBe(height);
  },
);
