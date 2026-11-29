import {expect, it} from 'vitest';
import {
  NEXT_BOX,
  boxOfTextElement,
  canTypeInBox,
  takesManyRows,
  withTypedText,
} from '@core/slides';
import {BUILT_IN_THEMES} from '@core/theme/builtIn';
import {BUILT_IN_THEME_IDS, SONG_THEME_IDS} from '@core/theme/builtIn/ids';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {builtIn} from '@fixtures/core/themeOutput';

const hymnTheme = BUILT_IN_THEMES.find(
  theme => theme.id === SONG_THEME_IDS.dark.hymnTitle,
);

it('takes a hymn typed into the number box as the hymn of the slide', () => {
  if (hymnTheme === undefined) throw new Error('no hymn title theme');
  const slide = lyricsSlide(1, '');
  const typed = withTypedText(hymnTheme, slide, {
    box: '찬송가',
    text: '새찬송가 7장',
  });
  expect(typed.hymn).toEqual({hymnal: 'new', number: 7});
  expect(typed.texts['찬송가']).toBe('새찬송가 7장');
  expect(
    withTypedText(hymnTheme, slide, {
      box: '찬송가',
      text: '통일 6장 찬양 성부 성자 성령',
    }).hymn,
  ).toEqual({hymnal: 'unified', number: 6});
});

it('keeps other texts and other boxes as typed', () => {
  if (hymnTheme === undefined) throw new Error('no hymn title theme');
  const slide = lyricsSlide(1, '');
  expect(
    withTypedText(hymnTheme, slide, {box: '찬송가', text: '새찬송가 7'}).hymn,
  ).toBe(slide.hymn);
  expect(
    withTypedText(hymnTheme, slide, {
      box: '찬송가',
      text: '새찬송가 7장 다른 노래',
    }).hymn,
  ).toBe(slide.hymn);
  expect(
    withTypedText(hymnTheme, slide, {box: '제목', text: '새찬송가 7장'}).hymn,
  ).toBe(slide.hymn);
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
