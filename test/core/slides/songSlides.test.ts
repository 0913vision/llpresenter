import {describe, expect, it} from 'vitest';
import {SONG_THEME_IDS} from '@core/theme';
import {
  importedSongTitle,
  songSlides,
  withSongTitle,
} from '@core/slides/songSlides';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {defaultSlideTransitions} from '@core/schema/app/preferences';

const making = {themes: null, transitions: defaultSlideTransitions};

function titleOf(lines: string[], more: {titleLineCount?: number} = {}) {
  return songSlides(making, {
    slides: [{titleSlide: true, lines, ...more}],
  })[0];
}

describe('the title slide of a hymn', () => {
  it('is the hymn, whose title the hymnal has', () => {
    expect(titleOf(['슬픈 마음 있는 사람', '새찬송가 91장'])).toMatchObject({
      theme: SONG_THEME_IDS.dark.hymnTitle,
      hymn: {hymnal: 'new', number: 91},
      texts: {},
    });
  });

  it('keeps a title with other words', () => {
    expect(titleOf(['예수로 나의 구주 삼고', '새찬송가 288장'])).toMatchObject({
      hymn: {hymnal: 'new', number: 288},
      texts: {제목: '예수로 나의 구주 삼고'},
    });
  });

  it('may say its number alone or before its title', () => {
    expect(titleOf(['통일찬송가 6장'])).toMatchObject({
      hymn: {hymnal: 'unified', number: 6},
      texts: {},
    });
    expect(titleOf(['91장 슬픈 노래'])).toMatchObject({
      hymn: {hymnal: 'new', number: 91},
      texts: {제목: '슬픈 노래'},
    });
  });

  it('is an ordinary title with more than a title beside the number', () => {
    const slide = titleOf(['슬픈 마음', '새찬송가 91장', 'A Sad Heart']);
    expect(slide?.theme).toBe(SONG_THEME_IDS.dark.title);
    expect(slide?.texts).toEqual({
      제목: '슬픈 마음',
      부제: '새찬송가 91장\nA Sad Heart',
    });
  });
});

it('gives other songs their title and their subtitle', () => {
  const slide = titleOf(['빛의 길', 'The Way of Light']);
  expect(slide?.theme).toBe(SONG_THEME_IDS.dark.title);
  expect(slide?.texts).toEqual({제목: '빛의 길', 부제: 'The Way of Light'});
});

it('names a song after its title slide', () => {
  const name = (lines: string[], titleLineCount?: number) =>
    importedSongTitle({
      titleSlide: true,
      lines,
      ...(titleLineCount === undefined ? {} : {titleLineCount}),
    });
  expect(name(['빛의 길', 'The Way of Light'])).toBe('빛의 길');
  expect(name(['빛의', '길'], 2)).toBe('빛의 길');
  expect(name(['슬픈 마음', '새찬송가 91장'])).toBe('슬픈 마음');
  expect(name(['통일찬송가 6장'])).toBe('찬양 성부 성자 성령');
  expect(name(['새찬송가 999장'])).toBe('새찬송가 999장');
});

describe('withSongTitle', () => {
  it('renames the 제목 that shows the old title', () => {
    const slides = [
      slideOf(1, 'songTitle', {texts: {제목: '빛의 길'}}),
      lyricsSlide(2, '첫 줄'),
    ];
    expect(withSongTitle(slides, '빛의 길', '빛의 길 (2)')[0]?.texts).toEqual({
      제목: '빛의 길 (2)',
    });
  });

  it('renames a first slide whose 가사 is only the title, and leaves lyrics alone otherwise', () => {
    const sung = [lyricsSlide(1, '빛의 길'), lyricsSlide(2, '첫 줄')];
    expect(
      withSongTitle(sung, '빛의 길', '빛의 길 (2)').map(s => s.texts),
    ).toEqual([{가사: '빛의 길 (2)'}, {가사: '첫 줄'}]);
    const lyrics = [lyricsSlide(1, '첫 줄'), lyricsSlide(2, '빛의 길')];
    expect(withSongTitle(lyrics, '빛의 길', '새 제목')).toBe(lyrics);
  });
});
