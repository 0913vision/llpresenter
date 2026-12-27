import type {MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {SlidesItem} from '@core/schema/services/service';
import {makeSlide, pictureSlide, type SlideMaking} from '@core/slides';

export function takesPictureSlides(kind: SlidesItem['kind']): boolean {
  return kind === 'blank' || kind === 'notice';
}

/** The slide made by 그림 추가, also used when a file lands in a gap. */
export function mediaSlide(
  making: SlideMaking,
  id: MediaId,
  kind: MediaItem['kind'] | undefined,
) {
  return kind === 'video'
    ? makeSlide(making, 'media', {background: {kind: 'media', media: id}})
    : pictureSlide(making, id);
}
