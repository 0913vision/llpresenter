import type {SlideId} from '@core/schema/common/ids';
import type {Themes} from '@core/schema/screens/themes';
import type {Slide} from '@core/schema/slides/slide';
import {themeOfSlide} from '@core/theme';

/** The next slide in this direction, skipping titles and stopping at the ends. */
export function adjacentSlide(
  slides: readonly Slide[],
  id: SlideId,
  {direction, themes}: {direction: -1 | 1; themes: Themes | null},
): SlideId | undefined {
  const start = slides.findIndex(slide => slide.id === id);
  if (start < 0) return undefined;
  for (
    let index = start + direction;
    index >= 0 && index < slides.length;
    index += direction
  ) {
    const slide = slides[index];
    if (
      slide !== undefined &&
      themeOfSlide(themes, slide).purpose !== 'title'
    ) {
      return slide.id;
    }
  }
  return undefined;
}
