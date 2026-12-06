import {
  isItemOfKind,
  type ServiceItem,
  type ServiceItemOf,
} from '@core/schema/services/service';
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

    const song = songFromItem(item);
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

/** Groups songs by the first section with each name, in service order. */
export function worshipSections(
  order: readonly ServiceItem[],
): ReadonlyMap<string, readonly Song[]> {
  const sections = new Map<string, Song[]>();
  let songs: Song[] | undefined;
  for (const item of order) {
    if (isItemOfKind(item, 'header')) {
      const name = item.name.trim();
      songs = undefined;
      if (name && !sections.has(name)) {
        songs = [];
        sections.set(name, songs);
      }
    } else if (songs !== undefined && isItemOfKind(item, 'song')) {
      songs.push(songFromItem(item));
    }
  }
  return sections;
}

function songFromItem(item: ServiceItemOf<'song'>): Song {
  const hymn = item.slides.find(slide => slide.hymn?.hymnal === 'new')?.hymn;
  return hymn
    ? {title: item.name, hymnNumber: hymn.number}
    : {title: item.name};
}
