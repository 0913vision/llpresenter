import {expect, it} from 'vitest';
import {
  boxOverrideOf,
  resetBoxOverride,
  slideScreenOf,
  withBoxOverride,
} from '@core/slides';
import {BUILT_IN_THEME_IDS} from '@core/theme';
import {lyricsSlide} from '@fixtures/core/slides';
import {builtIn, THEME_MAIN} from '@fixtures/core/themeOutput';

const theme = builtIn(BUILT_IN_THEME_IDS.lyrics);
const audience = {id: THEME_MAIN, kind: 'audience'} as const;
const frame = {x: 35, y: 95, w: 1024, h: 200};

function textBox(layout: ReturnType<typeof slideScreenOf>) {
  const box = layout?.elements.find(element => element.kind === 'text');
  if (box?.kind !== 'text') throw new Error('Text box is missing');
  return box;
}

it('merges only edited properties of the named box and inherits later theme edits', () => {
  const slide = lyricsSlide(1, 'Lyrics');
  const own = withBoxOverride(slide, '가사', {align: 'right', frame});
  const patched = withBoxOverride(own, '가사', {bold: false, size: 91});
  const base = slideScreenOf(theme, audience, undefined);
  if (base === null) throw new Error('Audience layout is missing');
  const original = textBox(base);
  const grouped = {
    ...base,
    stacks: [
      {texts: [original.id], anchor: 'center', at: 500, gap: 0},
    ] as const,
    elements: base.elements.map(element =>
      element === original
        ? {
            ...original,
            style: {...original.style, color: '#334455'},
            fit: {sizes: [200, 100], together: true},
          }
        : element,
    ),
  };
  const later = {...theme, screens: {...theme.screens, audience: grouped}};
  const applied = slideScreenOf(later, audience, patched.boxOverrides);
  expect(textBox(applied)).toMatchObject({
    frame,
    style: {weight: 400, size: 91, align: 'right', color: '#334455'},
    fit: {sizes: [91], together: false},
  });
  expect(applied?.stacks).toEqual([]);
  expect(slideScreenOf(later, audience, slide.boxOverrides)).toBe(grouped);
  expect(withBoxOverride(patched, '가사', {size: 91})).toBe(patched);
});

it('resets only the chosen box and removes the record after its last entry', () => {
  const slide = lyricsSlide(1, 'Lyrics');
  const one = withBoxOverride(slide, '가사', {color: '#AABBCC'});
  const two = withBoxOverride(one, '제목', {bold: true});
  expect(resetBoxOverride(two, 'unused')).toBe(two);
  expect(resetBoxOverride(two, '제목')).toEqual(one);
  expect(resetBoxOverride(one, '가사')).toEqual(slide);
  expect(boxOverrideOf(slide, 'constructor')).toBeUndefined();
});

it('refuses a thirteenth box while still allowing an existing one to change', () => {
  const slide = lyricsSlide(1, 'Lyrics', {
    boxOverrides: Object.fromEntries(
      Array.from({length: 12}, (_, index) => [`Box ${index}`, {frame}]),
    ),
  });
  expect(withBoxOverride(slide, 'New', {bold: true})).toBe(slide);
  expect(
    boxOverrideOf(withBoxOverride(slide, 'Box 0', {bold: true}), 'Box 0'),
  ).toEqual({frame, bold: true});
});
