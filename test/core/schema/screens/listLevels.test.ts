import {expect, it} from 'vitest';
import * as v from 'valibot';
import {themeElementSchema, DEFAULT_LEVELS} from '@core/schema/screens/theme';
import {builtIn} from '@fixtures/core/themeOutput';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';

it('allows exactly two bounded settings or no list settings', () => {
  const screen = builtIn(BUILT_IN_THEME_IDS.notice).screens.audience;
  if (screen.mode !== 'own') throw new Error('Missing layout');
  const element = screen.elements.find(
    entry => entry.kind === 'text' && entry.style.bullets,
  );
  if (element?.kind !== 'text') throw new Error('Missing list');
  const accepts = (levels: unknown) =>
    v.safeParse(themeElementSchema, {
      ...element,
      style: {...element.style, levels},
    }).success;
  expect(v.safeParse(themeElementSchema, element).success).toBe(true);
  expect(DEFAULT_LEVELS).toEqual([
    {indent: 60, bullet: 'circle', scale: 1},
    {indent: 60, bullet: 'disc', scale: 1},
  ]);
  expect(accepts(DEFAULT_LEVELS)).toBe(true);
  expect(accepts([DEFAULT_LEVELS[0]])).toBe(false);
  expect(accepts([...DEFAULT_LEVELS, DEFAULT_LEVELS[1]])).toBe(false);
  for (const invalid of [
    {scale: 0.49},
    {scale: 1.01},
    {indent: -1},
    {indent: 961},
    {bullet: 'star'},
    {bullet: 'ring'},
  ]) {
    expect(
      accepts([{...DEFAULT_LEVELS[0], ...invalid}, DEFAULT_LEVELS[1]]),
    ).toBe(false);
  }
});
