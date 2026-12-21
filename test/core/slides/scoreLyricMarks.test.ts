import {expect, it} from 'vitest';
import {
  alignLyricLine,
  settleScoreLyricMark,
  scoreLyricMarks,
  propagateScoreLyrics,
} from '@core/slides';
import {lyricsSlide} from '@fixtures/core/slides';

it.each([
  ['가나', '가나', []],
  ['가나', '가다', [{index: 1, other: '다', readingIndex: 1}]],
  ['가다나', '가나', [{index: 1, other: '', readingIndex: 1}]],
  ['가나', '가다나', []],
  ['가 나', '가나', []],
  ['가 다', '가나', [{index: 2, other: '나', readingIndex: 1}]],
])('aligns %s to %s on syllables', (text, reading, marks) => {
  expect(alignLyricLine(text, reading)).toEqual(marks);
});

it('marks current text offsets and clears a fix or a checked slide', () => {
  const slide = lyricsSlide(1, '가나\n다라', {
    scoreReading: {text: '가나\n다마', checked: false},
  });
  expect(scoreLyricMarks(slide)).toEqual([
    {index: 4, other: '마', readingIndex: 1},
  ]);
  expect(scoreLyricMarks({...slide, texts: {가사: '가나\n다마'}})).toEqual([]);
  expect(
    scoreLyricMarks({
      ...slide,
      scoreReading: {text: '가나\n다마', checked: true},
    }),
  ).toEqual([]);
  expect(scoreLyricMarks(lyricsSlide(2, '가나'))).toEqual([]);
});

it('propagates only to the same picture and original lyrics', () => {
  const picture = 'a'.repeat(64);
  const before = [
    lyricsSlide(1, '가나', {scorePicture: picture}),
    lyricsSlide(2, '가나', {scorePicture: picture}),
    lyricsSlide(3, '가다', {scorePicture: picture}),
    lyricsSlide(4, '가나', {scorePicture: 'b'.repeat(64)}),
  ];
  const after = before.map((slide, index) =>
    index === 0 ? {...slide, texts: {가사: '가라'}} : slide,
  );
  const result = propagateScoreLyrics(before, after);
  expect(result.map(slide => slide.texts['가사'])).toEqual([
    '가라',
    '가라',
    '가다',
    '가나',
  ]);
});

it('keeps a syllable by settling only its aligned reading', () => {
  const slide = lyricsSlide(1, '가나\n다라마', {
    scoreReading: {text: '가바\n다 사아', checked: false},
  });
  const kept = settleScoreLyricMark(slide, 4, 'keep');
  expect(kept.texts).toEqual(slide.texts);
  expect(kept.scoreReading?.text).toBe('가바\n다 라아');
  expect(scoreLyricMarks(kept).map(mark => mark.index)).toEqual([1, 5]);
  const replaced = settleScoreLyricMark(kept, 5, 'replace');
  expect(replaced.texts['가사']).toBe('가나\n다라아');
  expect(scoreLyricMarks(replaced).map(mark => mark.index)).toEqual([1]);
  expect(settleScoreLyricMark(replaced, 5, 'keep')).toBe(replaced);
});

it('inserts the kept syllable at an OCR deletion', () => {
  const slide = lyricsSlide(1, '가다나', {
    scoreReading: {text: '가 나', checked: false},
  });
  const kept = settleScoreLyricMark(slide, 1, 'keep');
  expect(kept.scoreReading?.text).toBe('가 다나');
  expect(scoreLyricMarks(kept)).toEqual([]);
  const replaced = settleScoreLyricMark(slide, 1, 'replace');
  expect(replaced.texts['가사']).toBe('가나');
  expect(scoreLyricMarks(replaced)).toEqual([]);
});
