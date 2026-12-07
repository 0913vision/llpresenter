import {expect, it} from 'vitest';
import {fitThumbnailPercent, thumbnailColumns} from '@core/slides';

it.each([
  {width: 720, gap: 12, columns: 3, expected: 96},
  {width: 986.4, gap: 12, columns: 4, expected: 99},
  {width: 986.39, gap: 12, columns: 4, expected: 98},
  {width: 816, gap: 24, columns: 5, expected: 60},
  {width: 780, gap: 12, columns: 6, expected: 50},
  {width: 2400, gap: 12, columns: 4, expected: 200},
])(
  'fits $columns columns at $expected% in $width px with a $gap px gap',
  ({width, gap, columns, expected}) => {
    const measure = {width, gap};
    const percent = fitThumbnailPercent(measure, columns);
    expect(percent).toBe(expected);
    expect(thumbnailColumns(measure, expected * 2.4)).toBe(columns);
    if (expected < 200) {
      expect(thumbnailColumns(measure, (expected + 1) * 2.4)).toBe(columns - 1);
    }
  },
);

it.each([0, 779.99, 3432, Infinity])(
  'disables six columns at width %i',
  width => {
    expect(fitThumbnailPercent({width, gap: 12}, 6)).toBeUndefined();
  },
);
