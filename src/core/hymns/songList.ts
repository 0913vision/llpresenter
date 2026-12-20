import type {ServiceItem} from '@core/schema/services/service';
import type {Hymn} from '@core/schema/songs/hymn';
import {hymnOf} from '@core/schema/songs/hymnOf';
import type {Song} from '@core/schema/songs/song';
import {scoreHymn} from './scoreHymn';
import {hymnByTitle, hymnInTitle} from './hymns';

/** The hymn displayed in song lists, including inferred hymn references. */
export function songListHymn(
  source:
    | Pick<Song, 'format' | 'title' | 'titleSlide' | 'hymn' | 'score'>
    | ServiceItem,
): Hymn | undefined {
  const stored = hymnOf(source);
  if (stored !== undefined) return stored;
  if ('format' in source) {
    if (source.score) return scoreHymn(source.title);
    return (
      hymnInTitle(source.title) ??
      hymnInTitle(source.titleSlide?.texts['제목'] ?? '') ??
      hymnByTitle(source.title)
    );
  }
  if (source.kind !== 'song' || !('slides' in source)) return undefined;
  if (source.score) return scoreHymn(source.name);
  return hymnInTitle(source.name) ?? hymnByTitle(source.name);
}

interface SongListKey {
  readonly id: string;
  readonly title: string;
  readonly hymn?: Hymn | undefined;
}

const TITLES = new Intl.Collator('ko', {numeric: true});

export function compareSongTitles(a: SongListKey, b: SongListKey): number {
  return TITLES.compare(a.title, b.title) || a.id.localeCompare(b.id);
}

/** Hymns by hymnal and number, then other songs by Korean numeric title. */
export function compareSongList(a: SongListKey, b: SongListKey): number {
  if (a.hymn !== undefined && b.hymn !== undefined) {
    return (
      a.hymn.hymnal.localeCompare(b.hymn.hymnal) ||
      a.hymn.number - b.hymn.number ||
      a.id.localeCompare(b.id)
    );
  }
  if (a.hymn !== undefined) return -1;
  if (b.hymn !== undefined) return 1;
  return compareSongTitles(a, b);
}
