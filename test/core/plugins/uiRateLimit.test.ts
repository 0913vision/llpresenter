import {expect, it} from 'vitest';
import {UiRateLimit} from '@core/plugins';

it('accepts fifty messages per rolling second and throttles warnings', () => {
  const rate = new UiRateLimit();
  for (let index = 0; index < 50; index++) {
    expect(rate.accept(400 + index)).toBe(true);
  }
  expect(rate.accept(1000)).toBe(false);
  expect(rate.shouldWarn(1000)).toBe(true);
  expect(rate.shouldWarn(1399)).toBe(false);
  expect(rate.accept(1399)).toBe(false);
  expect(rate.accept(1400)).toBe(true);
  expect(rate.accept(1400)).toBe(false);
  expect(rate.shouldWarn(2000)).toBe(true);
});
