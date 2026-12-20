import {describe, expect, it} from 'vitest';
import {defaultSlideTransitions} from '@core/schema/app/preferences';
import {createMediaId} from '@core/schema/common/ids';
import {SLIDE_LIMITS} from '@core/schema/slides/slide';
import {attachScore, scoreCountNotice} from '@core/slides/scoreSlides';
import {SCORE_THEME_IDS} from '@core/theme/builtIn/ids';
import {lyricsSlide, slideOf} from '@fixtures/core/slides';

const making = {themes: null, transitions: defaultSlideTransitions};
const pictures = [1, 2, 3].map(number =>
  createMediaId(`00000000-0000-4000-8000-00000000000${number}`),
);
const title = slideOf(1, 'songTitle');
const first = lyricsSlide(2, 'lyrics', {label: '1절', next: 'next'});
const second = lyricsSlide(3, 'more');
const slides = [title, first, second];

describe('attachScore', () => {
  it('pairs lyric slides in order, preserving their contents and skipping titles', () => {
    const result = attachScore(making, slides, pictures.slice(0, 2));
    expect(result?.lyrics).toBe(2);
    expect(result?.slides).toEqual([
      title,
      {
        ...first,
        theme: SCORE_THEME_IDS.audienceStage,
        background: {kind: 'media', media: pictures[0]},
      },
      {
        ...second,
        theme: SCORE_THEME_IDS.audienceStage,
        background: {kind: 'media', media: pictures[1]},
      },
    ]);
    expect(result?.slides[0]).toBe(title);
  });
  it('adds an empty lyric slide for an extra picture', () => {
    const result = attachScore(making, slides, pictures);
    expect(result?.slides[3]).toMatchObject({
      theme: SCORE_THEME_IDS.audienceStage,
      texts: {},
      background: {kind: 'media', media: pictures[2]},
    });
  });
  it('keeps unmatched lyrics and replaces an existing score', () => {
    const attached = attachScore(making, slides, pictures.slice(0, 2));
    if (attached === null) throw new Error('Expected score');
    const replaced = attachScore(making, attached.slides, pictures.slice(2));
    expect(replaced?.slides[1]?.background).toEqual({
      kind: 'media',
      media: pictures[2],
    });
    expect(replaced?.slides[2]).toBe(attached.slides[2]);
  });
  it('refuses empty exports and additions beyond the slide limit', () => {
    expect(attachScore(making, slides, [])).toBeNull();
    expect(
      attachScore(
        making,
        Array.from({length: SLIDE_LIMITS.slides}, () => title),
        pictures,
      ),
    ).toBeNull();
  });
});

it('reports only mismatched counts', () => {
  expect(scoreCountNotice(2, 2)).toBeUndefined();
  expect(scoreCountNotice(1, 2)).toBe(
    '악보 1장을 가사 슬라이드 2장 중 앞의 1장에 붙였습니다.',
  );
  expect(scoreCountNotice(3, 2)).toBe(
    '악보 3장 중 2장을 가사 슬라이드에 붙이고 1장을 새 슬라이드로 추가했습니다.',
  );
});
