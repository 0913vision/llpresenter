import {continuousSections, type ServiceRow} from '@core/presentation';
import {lyricsSlide} from '@fixtures/core/slides';
import {expect, it} from 'vitest';

const geometry = {
  tracks: 2,
  stride: 100,
  rowGap: 20,
  inset: 14,
  band: 30,
  heading: 37,
};
const rows: readonly ServiceRow[] = [
  {id: 'section', kind: 'header', title: 'Section'},
  {id: 'before', kind: 'song', title: 'Before'},
  {id: 'empty', kind: 'song', title: 'Empty'},
  {id: 'target', kind: 'song', title: 'Target'},
];
const tiles = {
  before: [1, 2, 3].map(position => ({
    slide: lyricsSlide(position, 'Before'),
    auto: {},
    caption: null,
    labelColor: 'none' as const,
  })),
};

it('includes the height and slide count of sections outside the drawn window', () => {
  const layout = continuousSections(rows, tiles, geometry);
  expect(layout.slice(-2)).toMatchObject([
    {top: 275, number: 3, height: 30},
    {top: 305, number: 3, height: 30},
  ]);
});

it('recomputes offsets for a new track count and gives missing tile data only a band', () => {
  const layout = continuousSections(rows, tiles, {...geometry, tracks: 3});
  expect(layout.map(section => [section.top, section.height])).toEqual([
    [14, 37],
    [51, 124],
    [175, 30],
    [205, 30],
  ]);
});
