import {expect, it} from 'vitest';
import {fitThumbnailWidth} from '@core/slides';
import {THUMBNAIL_FIT_COLUMNS} from '@core/schema/app/thumbnailFit';

it.each(THUMBNAIL_FIT_COLUMNS)(
  'fits exactly %i tiles and their gaps',
  columns => {
    for (const width of [278, 569.375, 840, 1389.8125, 3300]) {
      for (const gap of [12, 24]) {
        const tile = fitThumbnailWidth(width, gap, columns);
        if (tile === undefined) throw new Error('Expected a measured tile');
        expect(tile * columns + gap * (columns - 1)).toBeCloseTo(width, 9);
      }
    }
  },
);

it.each([0, 59, 60, NaN, Infinity])(
  'rejects an unusable width of %s',
  width => {
    expect(fitThumbnailWidth(width, 12, 6)).toBeUndefined();
  },
);
