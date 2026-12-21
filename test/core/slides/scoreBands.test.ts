import {expect, it} from 'vitest';
import {
  scoreInk,
  scoreBands,
  squeezeScoreGaps,
  removeScoreMarks,
  type InkPicture,
} from '@core/slides';

function draw(
  width: number,
  height: number,
  rectangles: ReadonlyArray<readonly [number, number, number, number]>,
): InkPicture {
  const ink = new Uint8Array(width * height);
  for (const [x, y, w, h] of rectangles) {
    for (let row = y; row < y + h; row++) {
      ink.fill(1, row * width + x, row * width + x + w);
    }
  }
  return {width, height, ink};
}
it('finds two staves, misses the title and notes below the staff, and cuts the dense lyric rows', () => {
  const staff = [30, 34, 38, 42, 46, 90, 94, 98, 102, 106].map(
    y => [5, y, 90, 1] as const,
  );
  const picture = draw(100, 150, [
    ...staff,
    [30, 4, 40, 10],
    [20, 48, 5, 4],
    [22, 110, 5, 4],
    [10, 60, 8, 9],
    [40, 60, 8, 9],
    [10, 125, 8, 9],
    [40, 125, 8, 9],
  ]);
  const pixels = Buffer.alloc(100 * 150 * 4, 255);
  picture.ink.forEach((value, index) => {
    pixels.fill(value ? 0 : 235, index * 4, index * 4 + 3);
  });
  const bands = scoreBands(scoreInk(100, 150, pixels), false);
  expect(bands).toHaveLength(2);
  expect(bands[0]?.rect).toEqual({
    x: 0.1,
    y: 56 / 150,
    width: 0.38,
    height: 17 / 150,
  });
  expect(bands[1]?.rect.y).toBeCloseTo(121 / 150);
  expect(
    bands.map(band => band.ink.reduce((sum, value) => sum + value, 0)),
  ).toEqual([144, 144]);
  expect(
    scoreBands(
      draw(100, 50, [
        [10, 5, 70, 1],
        [30, 20, 20, 8],
      ]),
    ),
  ).toEqual([]);
});
it('squeezes a wide gap without dropping ink', () => {
  const picture = draw(50, 10, [
    [4, 1, 5, 6],
    [40, 1, 5, 6],
  ]);
  const band = squeezeScoreGaps(picture, 3);
  expect(band.width).toBe(13);
  expect(band.ink.reduce((sum, value) => sum + value, 0)).toBe(60);
});
it('removes the narrow leading verse digit and flat midline hyphen, preserving glyphs', () => {
  const picture = draw(80, 20, [
    [2, 4, 4, 12],
    [22, 4, 12, 12],
    [40, 9, 7, 2],
    [60, 4, 12, 12],
  ]);
  const cleared = removeScoreMarks(picture, 12);
  expect(cleared.ink.reduce((sum, value) => sum + value, 0)).toBe(288);
  expect(picture.ink.reduce((sum, value) => sum + value, 0)).toBe(350);
});

it('removes a wider outlined verse digit before the first lyric glyph', () => {
  const picture = draw(60, 20, [
    [2, 4, 9, 1],
    [2, 15, 9, 1],
    [2, 5, 1, 10],
    [10, 5, 1, 10],
    [26, 4, 12, 12],
  ]);
  expect(
    removeScoreMarks(picture, 12).ink.reduce((sum, value) => sum + value, 0),
  ).toBe(144);
});
