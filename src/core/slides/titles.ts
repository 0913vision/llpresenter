import type {Slide} from '@core/schema/slides/slide';
import type {SlideBackground} from '@core/schema/screens/theme';
import {makeSlide, type SlideMaking} from './make';

/** A 타이틀 that can be put in: its names and what is behind them. */
export interface TitleCard {
  readonly name: string;
  readonly english: string;
  readonly background?: SlideBackground | undefined;
}

/**
 * A title slide with the card's name and, when it has one, its English name and
 * background.
 */
export function titleSlide(making: SlideMaking, title: TitleCard): Slide {
  return makeSlide(making, 'title', {
    texts: {
      제목: title.name,
      ...(title.english === '' ? {} : {영문: title.english}),
    },
    ...(title.background === undefined ? {} : {background: title.background}),
  });
}

/** Uses the first saved card with this name, or the title theme with the name alone. */
export function namedTitleSlide(making: SlideMaking, name: string): Slide {
  const title = making.themes?.titles?.find(card => card.name === name);
  return titleSlide(making, title ?? {name, english: ''});
}
