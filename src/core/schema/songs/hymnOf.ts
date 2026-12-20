import type {ServiceItem} from '../services/service';
import type {Hymn} from './hymn';
import type {Song} from './song';
import {SONG_TITLE_LABELS, songTitleIndex} from './songTitle';

/** The hymn stored on the title slide of a library song or service item. */
export function hymnOf(
  source:
    | Pick<Song, 'format' | 'titleSlide' | 'hymn'>
    | ServiceItem
    | {
        readonly kind: 'song';
        readonly name: string;
        readonly slides: Song['slides'];
      },
): Hymn | undefined {
  if ('format' in source) return source.hymn ?? source.titleSlide?.hymn;
  if (source.kind !== 'song' || !('slides' in source)) return undefined;
  const {slides, name} = source;
  const opening = slides[0];
  if (
    opening?.label === SONG_TITLE_LABELS.opening &&
    !opening.texts['가사']?.trim()
  ) {
    return opening.hymn;
  }
  return slides[songTitleIndex(slides, name)]?.hymn;
}
