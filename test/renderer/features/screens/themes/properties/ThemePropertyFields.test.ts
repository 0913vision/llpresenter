import {expect, it} from 'vitest';
import {defaultTextSize} from '@renderer/features/screens/themes/properties/ThemePropertyFields';

it.each([
  ['', 1],
  ['text', 1],
  ['one\ntwo\nthree\nfour', 4],
  [`${'line\n'.repeat(9)}last`, 6],
] as const)('fits the initial text to %s within six lines', (value, lines) => {
  expect(defaultTextSize(value)).toEqual({
    minHeight: `calc(${lines} * 1lh + var(--space-8) * 2)`,
    maxHeight: 'calc(6 * 1lh + var(--space-8) * 2)',
  });
});
