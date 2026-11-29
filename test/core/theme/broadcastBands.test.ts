import {expect, it} from 'vitest';
import type {ThemeFill} from '@core/schema/screens/theme';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';

/** The opacity of the darkest part of a fill. */
function darkest(fill: ThemeFill): number {
  return 'stops' in fill
    ? Math.max(...fill.stops.map(stop => stop.opacity))
    : fill.opacity;
}

/** Whether a fill is black all over. */
function black(fill: ThemeFill): boolean {
  return 'stops' in fill
    ? fill.stops.every(stop => stop.color === '#000000')
    : fill.color === '#000000';
}

it('gives every black 방송 band of the built-in themes 90 percent at its darkest', () => {
  const bands = BUILT_IN_THEMES.flatMap(theme => {
    const broadcast = theme.screens.broadcast;
    if (broadcast.mode !== 'own') return [];
    return broadcast.elements.flatMap(element =>
      element.kind === 'shape' && black(element.fill)
        ? [[theme.name, darkest(element.fill)] as const]
        : [],
    );
  });

  expect(bands.map(([name]) => name)).toEqual(
    expect.arrayContaining(['타이틀', '설교 제목', '찬양 가사']),
  );
  expect(bands).toEqual(bands.map(([name]) => [name, 90]));
});
