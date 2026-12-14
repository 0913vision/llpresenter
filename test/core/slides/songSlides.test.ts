import {describe, expect, it} from 'vitest';
import {contentValues, fillTemplates, SONG_THEME_IDS} from '@core/theme';
import {
  importedSongTitle,
  newSongSlides,
  songSlides,
  withSongTitle,
  withTitleHymn,
} from '@core/slides/songSlides';
import {slideTiles, tileContent} from '@core/slides';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {builtIn} from '@fixtures/core/themeOutput';
import {defaultSlideTransitions} from '@core/schema/app/preferences';

const making = {themes: null, transitions: defaultSlideTransitions};
const NEW_91 = {hymnal: 'new', number: 91} as const;
const TITLE_91 = '슬픈 마음 있는 사람';

function titleOf(lines: string[], more: {titleLineCount?: number} = {}) {
  return songSlides(making, {
    slides: [{titleSlide: true, lines, ...more}],
  })[0];
}

describe('the title slide of a hymn', () => {
  it('fills the same screen text for a new hymn and its imported counterpart', () => {
    const created = newSongSlides(making, TITLE_91, NEW_91);
    const imported = songSlides(making, {
      slides: [{titleSlide: true, lines: ['새찬송가 91장', TITLE_91]}],
    });
    expect(created[0]?.texts).toEqual({제목: TITLE_91});
    expect(created[0]?.theme).toBe(imported[0]?.theme);
    const screenText = (slides: typeof created) => {
      const [title] = slideTiles(slides, {kind: 'song', title: TITLE_91});
      if (title === undefined) throw new Error('Missing title slide');
      const theme = builtIn(title.slide.theme);
      const values = contentValues(theme, tileContent(title));
      return Object.values(theme.screens).map(screen =>
        screen.mode === 'own'
          ? screen.elements.flatMap(element =>
              element.kind === 'text'
                ? (fillTemplates(element.content, values) ?? [])
                : [],
            )
          : [],
      );
    };
    expect(screenText(created)).toEqual(screenText(imported));
    for (const texts of screenText(created)) {
      expect(texts.join(' ')).toContain(TITLE_91);
      expect(texts.join(' ')).toContain('새찬송가 91장');
    }
  });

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

describe('withTitleHymn', () => {
  it('marks and clears a hymn while retaining the light title theme and texts', () => {
    const ordinary = slideOf(1, 'songTitle', {
      theme: SONG_THEME_IDS.light.title,
      texts: {제목: '다른 제목', 부제: '부제목'},
    });
    const marked = withTitleHymn(ordinary, NEW_91);
    expect(marked).toMatchObject({
      theme: SONG_THEME_IDS.light.hymnTitle,
      hymn: NEW_91,
      texts: ordinary.texts,
    });
    expect(withTitleHymn(marked, undefined)).toEqual(ordinary);
  });

  it('updates a stored hymnal title and keeps a generated title when clearing', () => {
    const [created] = newSongSlides(making, TITLE_91, NEW_91);
    const imported = titleOf(['새찬송가 91장', TITLE_91]);
    if (created === undefined || imported === undefined) {
      throw new Error('Missing title slide');
    }
    const changed = withTitleHymn(created, {hymnal: 'unified', number: 6});
    expect(changed.texts['제목']).toBe('찬양 성부 성자 성령');
    expect(withTitleHymn(imported, undefined).texts['제목']).toBe(TITLE_91);
  });

  it('does nothing to a title with no hymn when clearing it', () => {
    const ordinary = slideOf(1, 'songTitle', {texts: {제목: '다른 제목'}});
    expect(withTitleHymn(ordinary, undefined)).toBe(ordinary);
  });

  it('drops the old number written by the former text entry path', () => {
    const original = slideOf(1, 'songTitle', {
      hymn: NEW_91,
      theme: SONG_THEME_IDS.dark.hymnTitle,
      texts: {찬송가: '새찬송가 91장'},
    });
    const changed = withTitleHymn(original, {hymnal: 'new', number: 92});
    expect(changed.texts['찬송가']).toBeUndefined();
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
    const first = lyricsSlide(1, '빛의 길', {label: '제목'});
    const verse = lyricsSlide(2, '첫 줄', {label: '1절'});
    expect(withSongTitle([first, verse], '빛의 길', '빛의 길 (2)')).toEqual([
      {...first, texts: {가사: '빛의 길 (2)'}},
      verse,
    ]);
    const lyrics = [lyricsSlide(1, '첫 줄'), lyricsSlide(2, '빛의 길')];
    expect(withSongTitle(lyrics, '빛의 길', '새 제목')).toBe(lyrics);
  });
});
