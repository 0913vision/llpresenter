import {expect, it} from 'vitest';
import {
  NEXT_BOX,
  boxOfTextElement,
  canTypeInBox,
  takesManyRows,
  withOwnText,
} from '@core/slides';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';
import {BUILT_IN_THEME_IDS, SONG_THEME_IDS} from '@core/theme/builtIn/ids';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {builtIn} from '@fixtures/core/themeOutput';

const hymnTheme = BUILT_IN_THEMES.find(
  theme => theme.id === SONG_THEME_IDS.dark.hymnTitle,
);

it('keeps hymn identity when the displayed number text is overridden', () => {
  const hymn = {hymnal: 'new', number: 91} as const;
  const slide = lyricsSlide(1, '', {hymn});
  const typed = withOwnText(slide, '찬송가', '새찬송가 7장');
  expect(typed.hymn).toEqual(hymn);
  expect(typed.texts['찬송가']).toBe('새찬송가 7장');
  expect(
    withOwnText(lyricsSlide(1, ''), '찬송가', '새찬송가 7장').hymn,
  ).toBeUndefined();
});

it('allows an override in the hymnal title without unlocking the number', () => {
  if (hymnTheme === undefined) throw new Error('no hymn title theme');
  const locked = {slide: lyricsSlide(1, ''), readOnly: false, unlocked: false};
  expect(canTypeInBox(hymnTheme, '제목', locked)).toBe(true);
  expect(canTypeInBox(hymnTheme, '찬송가', locked)).toBe(false);
});

it('takes several lines in 미리 보여줄 내용 and in a box set to 여러 줄, one in others', () => {
  if (hymnTheme === undefined) throw new Error('no hymn title theme');
  expect(takesManyRows(hymnTheme, NEXT_BOX)).toBe(true);
  for (const box of hymnTheme.boxes) {
    expect(takesManyRows(hymnTheme, box.name)).toBe(box.rows === 'many');
  }
});

it('shares which boxes can be typed over, including empty overrides', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.scripture);
  const slide = slideOf(1, 'scripture');
  const locked = {slide, readOnly: false, unlocked: false};
  expect(canTypeInBox(theme, '본문', locked)).toBe(true);
  expect(canTypeInBox(theme, '주소', locked)).toBe(false);
  expect(canTypeInBox(theme, '주소', {...locked, unlocked: true})).toBe(true);
  expect(canTypeInBox(theme, NEXT_BOX, locked)).toBe(false);
  expect(canTypeInBox(theme, NEXT_BOX, {...locked, unlocked: true})).toBe(true);
  expect(
    canTypeInBox(theme, NEXT_BOX, {
      ...locked,
      slide: {...slide, next: 'Own text'},
    }),
  ).toBe(true);
  expect(canTypeInBox(theme, '본문', {...locked, readOnly: true})).toBe(false);
  expect(canTypeInBox(theme, 'Other', {...locked, unlocked: true})).toBe(false);
});

it('maps only the exact token of one box to the slide field', () => {
  const theme = builtIn(BUILT_IN_THEME_IDS.scripture);
  expect(boxOfTextElement(theme, {content: ['{주소}']})).toBe('주소');
  expect(boxOfTextElement(theme, {content: [`{${NEXT_BOX}}`]})).toBe(NEXT_BOX);
  for (const content of [
    ['{본문} {주소}'],
    ['{본문}{본문}'],
    ['{본문}', '{주소}'],
    ['Text {본문}'],
    ['{(본문)}'],
    ['{Other}'],
  ]) {
    expect(boxOfTextElement(theme, {content})).toBeUndefined();
  }
});
