import type {MediaId} from '@core/schema/common/ids';
import type {Slide} from '@core/schema/slides/slide';
import type {ScoreOcrResult} from '@core/schema/songs/powerpointImport';
import {SCORE_THEME_IDS} from '@core/theme';
import {scoreLyricMarks} from './scoreLyricMarks';
import {makeSlide, type SlideMaking} from './make';

/** Makes one editable score slide per picture, with its own recognized draft lyrics. */
export function scoreSlides(
  making: SlideMaking,
  media: readonly MediaId[],
  ocr: ScoreOcrResult | undefined,
): readonly Slide[] {
  return media.map((id, index) => {
    const picture = ocr?.pictures?.[index];
    const reading = ocr?.readings?.[index];
    const rects = ocr?.bandRects?.[index];
    return makeSlide(making, 'lyrics', {
      theme: SCORE_THEME_IDS.audienceStage,
      background: {kind: 'media', media: id},
      texts: {가사: ocr?.available ? (ocr.lyrics[index] ?? '') : ''},
      ...(picture ? {scorePicture: picture} : {}),
      ...(rects === undefined ? {} : {scoreBandRects: rects}),
      ...(reading === undefined
        ? {}
        : {scoreReading: {text: reading, checked: false}}),
    });
  });
}

/** Summarizes the draft lyrics, including partial or unavailable recognition. */
export function scoreImportNotice(
  title: string,
  slides: readonly Slide[],
  ocr: ScoreOcrResult | undefined,
): {readonly title: string; readonly meta: string; readonly detail?: string} {
  if (ocr?.available !== true) {
    return {
      title: `${title}: 한국어 글자 인식 없음`,
      meta: '이 PC에는 한국어 글자 인식이 없어 가사를 비워 두었습니다.',
    };
  }
  const read = slides.filter(
    slide => (slide.texts['가사'] ?? '') !== '',
  ).length;
  const empty = slides.length - read;
  const doubtful = slides.reduce(
    (count, slide) => count + scoreLyricMarks(slide).length,
    0,
  );
  return {
    title: `${title}: 글자 인식으로 가사 ${read}장을 채웠습니다.`,
    ...(empty === 0 ? {} : {detail: `${empty}장은 읽지 못해 비워 두었습니다.`}),
    meta:
      ocr.readings !== undefined
        ? `확인할 글자 ${doubtful}개`
        : '틀린 글자가 있을 수 있으니 확인하십시오.',
  };
}
