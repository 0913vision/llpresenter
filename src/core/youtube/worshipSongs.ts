import {isItemOfKind, type ServiceItem} from '@core/schema/services/service';
import type {Song, WorshipSnapshot} from './templates';

/** Selects the distinct songs before the word and the last song after it. */
export function worshipSongs(
  order: readonly ServiceItem[],
): Pick<WorshipSnapshot, 'songs' | 'closingSong'> {
  const songs = new Map<string, Song>();
  let closingSong: Song | undefined;
  let afterWord = false;
  for (const item of order) {
    if (isItemOfKind(item, 'bible') || isItemOfKind(item, 'sermon')) {
      afterWord = true;
      continue;
    }
    if (!isItemOfKind(item, 'song')) continue;
    const title = item.name.trim();
    if (!title || (!afterWord && songs.has(title))) continue;

    const hymn = item.slides.find(slide => slide.hymn?.hymnal === 'new')?.hymn;
    const song = hymn
      ? {title: item.name, hymnNumber: hymn.number}
      : {title: item.name};
    if (afterWord) {
      closingSong = song;
    } else {
      songs.set(title, song);
    }
  }
  return {
    songs: [...songs.values()],
    ...(closingSong === undefined ? {} : {closingSong}),
  };
}
