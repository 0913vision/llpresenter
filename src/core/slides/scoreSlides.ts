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
): {readonly title: string; readonly meta?: string; readonly detail?: string} {
  const imported = `${title} 악보를 가져왔습니다.`;
  if (ocr?.available !== true) {
    return {
      title: imported,
      meta: '이 PC에서는 가사를 읽을 수 없습니다.',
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
    title: imported,
    ...(empty === 0
      ? {}
      : {detail: `악보 ${empty}장의 가사를 읽을 수 없습니다.`}),
    ...(ocr.readings === undefined
      ? {meta: '가사를 확인하십시오.'}
      : doubtful === 0
        ? {}
        : {meta: `글자 ${doubtful}곳을 확인하십시오.`}),
  };
}
