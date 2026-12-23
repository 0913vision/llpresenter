import {expect, it} from 'vitest';
import {createMediaId, createSongId} from '@core/schema/common/ids';
import {defaultSlideTransitions} from '@core/schema/app/preferences';
import {
  scoreSlides,
  scoreImportNotice,
  songItem,
  songItemBody,
} from '@core/slides';
import {SCORE_THEME_IDS} from '@core/theme';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import type {Song} from '@core/schema/songs/song';

const making = {themes: null, transitions: defaultSlideTransitions};
const song: Song = {
  format: 'llsong',
  schemaVersion: 2,
  id: createSongId('00000000-0000-4000-8000-000000000001'),
  title: 'Example',
  titleSlide: slideOf(1, 'songTitle'),
  slides: [
    lyricsSlide(2, 'One', {label: 'Verse'}),
    slideOf(3, 'songTitle', {texts: {제목: 'Title'}}),
    lyricsSlide(4, 'Two', {label: 'Chorus'}),
  ],
};

function pictures(count: number) {
  return Array.from({length: count}, (_, index) =>
    createMediaId(
      `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
    ),
  );
}

it('keeps the recognized lyrics of each picture without a label', () => {
  const media = pictures(3);
  const slides = scoreSlides(making, media, {
    available: true,
    lyrics: ['One\nTwo', '', 'Three'],
  });
  expect(slides.map(slide => slide.texts['가사'])).toEqual([
    'One\nTwo',
    '',
    'Three',
  ]);
  expect(slides.every(slide => slide.label === undefined)).toBe(true);
  expect(slides.map(slide => slide.background)).toEqual(
    media.map(id => ({kind: 'media', media: id})),
  );
  expect(
    slides.every(slide => slide.theme === SCORE_THEME_IDS.audienceStage),
  ).toBe(true);
});

it('makes blank lyrics when recognition is unavailable', () => {
  const slides = scoreSlides(making, pictures(2), {
    available: false,
    lyrics: ['Ignore'],
  });
  expect(slides.map(slide => slide.texts['가사'])).toEqual(['', '']);
});

it.each([
  {
    ocr: {available: true, lyrics: ['One', 'Two']},
    expected: {meta: '가사 확인이 필요합니다.'},
  },
  {
    ocr: {available: true, lyrics: ['One', '']},
    expected: {
      meta: '가사 확인이 필요합니다.',
      detail: '1장은 가사를 읽지 못했습니다.',
    },
  },
  {
    ocr: {available: false, lyrics: []},
    expected: {meta: '이 PC에서는 가사를 읽을 수 없어 비워 두었습니다.'},
  },
  {
    ocr: undefined,
    expected: {meta: '이 PC에서는 가사를 읽을 수 없어 비워 두었습니다.'},
  },
  {
    ocr: {
      available: true,
      lyrics: ['가나', '다라'],
      readings: ['가나', '다라'],
    },
    expected: {},
  },
  {
    ocr: {available: true, lyrics: ['가나', ''], readings: ['가나', '']},
    expected: {detail: '1장은 가사를 읽지 못했습니다.'},
  },
  {
    ocr: {available: true, lyrics: ['가나', ''], readings: ['다라', '']},
    expected: {
      meta: '글자 확인이 2곳 필요합니다.',
      detail: '1장은 가사를 읽지 못했습니다.',
    },
  },
])('summarizes OCR recognition', ({ocr, expected}) => {
  expect(
    scoreImportNotice('Example', scoreSlides(making, pictures(2), ocr), ocr),
  ).toStrictEqual({title: 'Example 악보를 가져왔습니다.', ...expected});
});

it('copies a score into the service and back with no synthetic title slides', () => {
  const {titleSlide: _titleSlide, ...source} = song;
  const score: Song = {
    ...source,
    score: true,
    slides: scoreSlides(making, pictures(2), {
      available: true,
      lyrics: ['One', 'Two'],
    }),
  };
  const item = songItem(score, making, {closingTitle: true});
  expect(item.score).toBe(true);
  expect(item.slides).toHaveLength(2);
  expect(item.slides.map(slide => slide.background)).toEqual(
    score.slides.map(slide => slide.background),
  );
  expect(songItemBody(item.slides, score)).toEqual(item.slides);
  expect(songItem(song, making, {closingTitle: true}).score).toBeUndefined();
});

it('retains per-slide comparison text and reports doubtful characters', () => {
  const ocr = {
    available: true,
    lyrics: ['가나', '다라'],
    readings: ['가다', '다라'],
    bandRects: [[{x: 0.1, y: 0.2, width: 0.5, height: 0.1}], [null]],
  };
  const slides = scoreSlides(making, pictures(2), ocr);
  expect(slides.map(slide => slide.scoreReading)).toEqual([
    {text: '가다', checked: false},
    {text: '다라', checked: false},
  ]);
  expect(slides.map(slide => slide.scoreBandRects)).toEqual(ocr.bandRects);
  expect(scoreImportNotice('Example', slides, ocr)).toStrictEqual({
    title: 'Example 악보를 가져왔습니다.',
    meta: '글자 확인이 1곳 필요합니다.',
  });
});
