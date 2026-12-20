import type {MediaId} from '@core/schema/common/ids';
import {SLIDE_LIMITS, type Slide} from '@core/schema/slides/slide';
import {SCORE_THEME_IDS, themeOf} from '@core/theme';
import {makeSlide, type SlideMaking} from './make';

/** Pairs the score pictures with lyric slides, leaving other slides untouched. */
export function attachScore(
  making: SlideMaking,
  slides: readonly Slide[],
  media: readonly MediaId[],
): {readonly slides: readonly Slide[]; readonly lyrics: number} | null {
  const isLyric = (slide: Slide): boolean =>
    themeOf(making.themes, slide.theme)?.purpose === 'lyrics';
  const lyrics = slides.filter(isLyric).length;
  if (
    media.length === 0 ||
    slides.length + Math.max(0, media.length - lyrics) > SLIDE_LIMITS.slides
  ) {
    return null;
  }
  let index = 0;
  const withScore = (slide: Slide, id: MediaId): Slide => ({
    ...slide,
    theme: SCORE_THEME_IDS.audienceStage,
    background: {kind: 'media', media: id},
  });
  const next = slides.map(slide => {
    if (!isLyric(slide)) return slide;
    const id = media[index++];
    return id === undefined ? slide : withScore(slide, id);
  });
  for (const id of media.slice(lyrics)) {
    next.push(withScore(makeSlide(making, 'lyrics'), id));
  }
  return {slides: next, lyrics};
}

/** Explains a mismatch between the number of score and lyric slides. */
export function scoreCountNotice(
  pictures: number,
  lyrics: number,
): string | undefined {
  if (pictures === lyrics) return undefined;
  if (pictures < lyrics) {
    return `악보 ${pictures}장을 가사 슬라이드 ${lyrics}장 중 앞의 ${pictures}장에 붙였습니다.`;
  }
  return `악보 ${pictures}장 중 ${lyrics}장을 가사 슬라이드에 붙이고 ${pictures - lyrics}장을 새 슬라이드로 추가했습니다.`;
}
