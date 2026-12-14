import {expect, it} from 'vitest';
import {hymnOf} from '@core/schema/songs/hymnOf';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';

const hymn = {hymnal: 'unified', number: 91} as const;
const titleSlide = slideOf(1, 'songTitle', {hymn});

it('reads the library title slide without interpreting the name', () => {
  const song = {format: 'llsong', title: '새찬송가 92장'} as const;
  expect(hymnOf({...song, titleSlide})).toEqual(hymn);
  expect(hymnOf(song)).toBeUndefined();
});

it('reads a service opening title but does not use a title inside a medley', () => {
  const song = {kind: 'song', name: '곡'} as const;
  const lyrics = lyricsSlide(2, '가사');
  expect(hymnOf({...song, slides: [titleSlide, lyrics]})).toEqual(hymn);
  expect(hymnOf({...song, slides: [lyrics, titleSlide]})).toBeUndefined();
  expect(
    hymnOf({
      ...song,
      slides: [slideOf(3, 'songTitle', {label: '전주'}), titleSlide, lyrics],
    }),
  ).toBeUndefined();
  expect(
    hymnOf({
      ...song,
      slides: [
        slideOf(3, 'songTitle', {texts: {제목: '곡'}}),
        titleSlide,
        lyrics,
      ],
    }),
  ).toBeUndefined();
});

it('does not take a hymn from a later title when the first lyrics repeat the song name', () => {
  const first = lyricsSlide(2, '곡', {label: '1절'});
  const song = {kind: 'song', name: '곡'} as const;
  expect(hymnOf({...song, slides: [first, titleSlide]})).toBeUndefined();
  expect(hymnOf({...song, slides: [titleSlide, first]})).toEqual(hymn);
});
