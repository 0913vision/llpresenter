import {expect, it} from 'vitest';
import {pushPosition} from '@core/output';

it('moves forward from exactly zero to one and is halfway near midtime', () => {
  expect(pushPosition(0)).toBe(0);
  expect(pushPosition(1)).toBe(1);
  expect(pushPosition(0.5)).toBeCloseTo(0.5, 1);
  for (let step = 1; step <= 1000; step += 1) {
    expect(pushPosition(step / 1000)).toBeGreaterThan(
      pushPosition((step - 1) / 1000),
    );
  }
});

it('matches the visible share of the new slide in the two-second push', () => {
  const shares = [
    0, 0.019, 0.068, 0.166, 0.294, 0.477, 0.654, 0.805, 0.92, 0.975, 0.999,
  ];
  shares.forEach((share, step) => {
    expect(Math.abs(pushPosition(step / 10) - share)).toBeLessThan(0.02);
  });
});
