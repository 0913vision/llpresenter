import {expect, it} from 'vitest';
import {
  boxOverrideOf,
  elementFrameKey,
  hasSlideLook,
  resetSlideLook,
  resetBoxOverride,
  slideScreenOf,
  withBoxOverride,
  withElementFrames,
} from '@core/slides';
import {BUILT_IN_THEME_IDS} from '@core/theme';
import {lyricsSlide} from '@fixtures/core/slides';
import {builtIn, THEME_MAIN, THEME_STAGE} from '@fixtures/core/themeOutput';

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
  const base = slideScreenOf(theme, audience);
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
  const applied = slideScreenOf(later, audience, patched);
  expect(textBox(applied)).toMatchObject({
    frame,
    style: {weight: 400, size: 91, align: 'right', color: '#334455'},
    fit: {sizes: [91], together: false},
  });
  expect(applied?.stacks).toEqual([]);
  expect(slideScreenOf(later, audience, slide)).toBe(grouped);
  expect(withBoxOverride(patched, '가사', {size: 91})).toBe(patched);
});

it('returns every box and frame to the theme while keeping the rest of the slide', () => {
  const slide = lyricsSlide(1, 'Lyrics', {theme: theme.id});
  const changed = {
    ...slide,
    boxOverrides: {a: {bold: true}, b: {frame}},
    elementFrames: {'theme:stage:a': frame, 'theme:broadcast:b': frame},
  };
  expect(hasSlideLook(changed)).toBe(true);
  expect(resetSlideLook(changed)).toStrictEqual(slide);
  expect(hasSlideLook(slide)).toBe(false);
  expect(resetSlideLook(slide)).toBe(slide);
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

it('applies the object frame only in its theme and layout, even when IDs repeat', () => {
  const layout = slideScreenOf(theme, audience);
  const background = layout?.elements.find(
    element => element.kind === 'background',
  );
  if (background === undefined) throw new Error('Missing background');
  const key = elementFrameKey(theme.id, 'audience', background.id);
  const slide = withElementFrames(
    lyricsSlide(1, 'Lyrics'),
    new Map([[key, frame]]),
  );
  expect(
    slideScreenOf(theme, audience, slide)?.elements.find(
      element => element.id === background.id,
    )?.frame,
  ).toEqual(frame);
  const stage = {id: THEME_STAGE, kind: 'stage'} as const;
  expect(slideScreenOf(theme, stage, slide)).toEqual(
    slideScreenOf(theme, stage),
  );
  const linked = {
    ...theme,
    screens: {...theme.screens, stage: {mode: 'same', as: 'audience'} as const},
  };
  expect(slideScreenOf(linked, stage, slide)).toEqual(
    slideScreenOf(theme, audience, slide),
  );
  const other = builtIn(BUILT_IN_THEME_IDS.notice);
  expect(slideScreenOf(other, audience, slide)).toEqual(
    slideScreenOf(other, audience),
  );
});
