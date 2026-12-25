import {expect, it} from 'vitest';
import {normalizeSlideText} from '@core/common/slideText';

it('normalizes line controls and removes invisible characters only', () => {
  expect(
    normalizeSlideText('A\r\nB\rC\vD\fE\u200b\u200c\u200d\u2060\ufeff'),
  ).toBe('A\nB\nC\nD\nE');
  const kept = '\tA\u00a0\u3000\tB  \n';
  expect(normalizeSlideText(kept)).toBe(kept);
});
