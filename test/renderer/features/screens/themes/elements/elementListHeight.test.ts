import {expect, it} from 'vitest';
import {elementListHeight} from '@renderer/features/screens/themes/elements/elementListHeight';

it.each([
  [0, 0],
  [3, 3],
  [8, 8],
  [12, 8],
])('fits %i elements in %i visible rows', (count, rows) => {
  expect(elementListHeight(count)).toBe(`calc(var(--size-row) * ${rows})`);
});
