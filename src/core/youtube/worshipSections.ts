import {
  isItemOfKind,
  type ServiceItem,
  type ServiceItemOf,
} from '@core/schema/services/service';
import type {Song} from './templates';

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
