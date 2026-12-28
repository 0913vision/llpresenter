import {setImmediate} from 'node:timers/promises';
import type {SongChange} from '@core/schema/services/contentDocuments';
import {
  LIBRARY_SEARCH_LIMITS,
  type LibrarySearchMatch,
  type LibrarySearchRequest,
  type LibrarySearchResult,
} from '@core/schema/songs/librarySearch';
import {
  compareSongTitles,
  compareSongList,
  hymnAt,
  hymnTitle,
  songListHymn,
} from '@core/hymns';
import type {Hymn, Hymnal} from '@core/schema/songs/hymn';
import {songSlidesOf, type Song} from '@core/schema/songs/song';
import {isInitialQuery, normalizeSearch, searchInitials} from '@core/search';

/**
 * How many songs the index builds before it lets other main process work run.
 */
export const INDEX_CHUNK_SIZE = 25;

interface SearchText {
  readonly original: string;
  readonly normalized: string;
  readonly initials: string;
}

interface IndexedSong {
  readonly songId: Song['id'];
  readonly score: true | undefined;
  readonly title: SearchText;
  readonly hymn: Hymn | undefined;
  readonly hymnalTitle: SearchText | undefined;
  readonly slideCount: number;
  readonly lines: readonly SearchText[];
}

function searchable(original: string): SearchText {
  const normalized = normalizeSearch(original);
  return {original, normalized, initials: searchInitials(normalized)};
}

function matches(text: SearchText, query: string, initials: boolean): boolean {
  return (initials ? text.initials : text.normalized).includes(query);
}

interface HymnQuery {
  readonly number: number;
  readonly hymnal?: Hymnal;
}

function hymnQueryOf(query: string): HymnQuery | undefined {
  const reference = query.endsWith('장') ? query : `${query}장`;
  const named = hymnAt(reference);
  if (named === null) return undefined;
  const {hymnal, number} = named.hymn;
  return /^\d+장$/u.test(reference) ? {number} : {hymnal, number};
}

function matchesTitle(
  song: IndexedSong,
  query: string,
  initials: boolean,
): boolean {
  return (
    matches(song.title, query, initials) ||
    (song.hymnalTitle !== undefined &&
      matches(song.hymnalTitle, query, initials))
  );
}

function matchesHymn(hymn: Hymn, query: HymnQuery): boolean {
  return (
    hymn.number === query.number &&
    (query.hymnal === undefined || hymn.hymnal === query.hymnal)
  );
}

function compareSongs(a: IndexedSong, b: IndexedSong): number {
  if (a.score !== b.score) return a.score ? 1 : -1;
  const compare = a.score ? compareSongList : compareSongTitles;
  return compare(
    {id: a.songId, title: a.title.original, hymn: a.hymn},
    {id: b.songId, title: b.title.original, hymn: b.hymn},
  );
}

/** One replaceable entry per song; normalized text is reused across queries. */
export class SongSearchIndex {
  private readonly songs = new Map<string, IndexedSong>();
  private readonly ordered: IndexedSong[] = [];

  get size(): number {
    return this.songs.size;
  }

  upsert(song: Song): void {
    this.remove(song.id);
    const slides = songSlidesOf(song);
    const hymn = songListHymn(song);
    const entry = {
      songId: song.id,
      score: song.score,
      title: searchable(song.title),
      hymn,
      hymnalTitle: hymn === undefined ? undefined : searchable(hymnTitle(hymn)),
      slideCount: slides.length,
      lines: slides.flatMap(slide =>
        Object.values(slide.texts).flatMap(text =>
          text.split('\n').map(searchable),
        ),
      ),
    };
    this.songs.set(song.id, entry);
    this.ordered.splice(this.insertionPoint(entry), 0, entry);
  }

  remove(songId: string): void {
    const entry = this.songs.get(songId);
    if (entry === undefined) return;
    this.songs.delete(songId);
    const position = this.ordered.indexOf(entry);
    if (position >= 0) this.ordered.splice(position, 1);
  }

  change({songId, document}: SongChange): void {
    if (document === null) this.remove(songId);
    else this.upsert(document.song);
  }

  clear(): void {
    this.songs.clear();
    this.ordered.length = 0;
  }

  search({
    query,
    score,
    includeScores,
    offset = 0,
    limit = LIBRARY_SEARCH_LIMITS.default,
  }: LibrarySearchRequest): LibrarySearchResult {
    const normalized = normalizeSearch(query);
    if (query !== '' && normalized === '') return {query, matches: []};
    const maximum = Math.min(limit, LIBRARY_SEARCH_LIMITS.max);
    const initials = isInitialQuery(normalized);
    const hymnQuery = hymnQueryOf(normalized);
    const results: LibrarySearchMatch[] = [];
    let skipped = 0;
    let count = 0;
    let kind = score;
    for (const song of this.ordered) {
      if (song.score !== kind) {
        if (!includeScores || !song.score) continue;
        kind = true;
        skipped = 0;
        count = 0;
      }
      if (count === maximum) continue;
      const hymnNumber = hymnQuery !== undefined && song.hymn !== undefined;
      if (hymnNumber && !matchesHymn(song.hymn, hymnQuery)) continue;
      const summary = {
        ...(song.score ? {score: song.score} : {}),
        songId: song.songId,
        title: song.title.original,
        slideCount: song.slideCount,
        ...(song.hymn === undefined ? {} : {hymn: song.hymn}),
      };
      let match: LibrarySearchMatch['match'] | undefined;
      if (hymnNumber || matchesTitle(song, normalized, initials)) {
        match = {kind: 'title'};
      } else {
        const line = song.lines.find(line =>
          matches(line, normalized, initials),
        );
        if (line !== undefined) {
          match = {kind: 'lyrics', line: line.original};
        }
      }
      if (match === undefined || skipped++ < offset) continue;
      results.push({...summary, match});
      count++;
      if (count === maximum && (!includeScores || kind)) break;
    }
    return {query, matches: results};
  }

  private insertionPoint(song: IndexedSong): number {
    let start = 0;
    let end = this.ordered.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      const current = this.ordered[middle];
      if (current !== undefined && compareSongs(current, song) < 0) {
        start = middle + 1;
      } else {
        end = middle;
      }
    }
    return start;
  }
}

/** Builds in bounded batches, yielding to other main-process work between them. */
export async function buildSongSearchIndex(
  songs: Iterable<Song>,
): Promise<SongSearchIndex> {
  const index = new SongSearchIndex();
  let count = 0;
  for (const song of songs) {
    index.upsert(song);
    if (++count % INDEX_CHUNK_SIZE === 0) await setImmediate();
  }
  return index;
}
