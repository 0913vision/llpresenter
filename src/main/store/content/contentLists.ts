import {
  ENTRY_ITEM_COUNT_MAX,
  ENTRY_SAVED_AT_MAX,
  type LibrarySong,
  type ServiceDocument,
  type ServiceEntry,
  type SongDocument,
  type TemplateDocument,
  type TemplateEntry,
} from '@core/schema/services/contentDocuments';
import {
  isItemOfKind,
  type Service,
  type Template,
} from '@core/schema/services/service';
import {songSlidesOf, type Song} from '@core/schema/songs/song';
import {compareSongTitles, songListHymn} from '@core/hymns';
import type {StoredDocument} from '../files/documents';
import {songFolderOf} from './songFolderEdits';

const TITLES = new Intl.Collator('ko', {numeric: true});

/**
 * The ordered 라이브러리 rows, each with the 예배 순서 that use the song (05,
 * "Header": "예배 2곳" and its tooltip).
 */
export function librarySongs(
  songs: ReadonlyArray<StoredDocument<Song>>,
  services: ReadonlyArray<StoredDocument<Service>>,
  songRoot: string,
): readonly LibrarySong[] {
  return songs
    .map(({data, access, file}) => {
      const folder = data.score ? undefined : songFolderOf(songRoot, file);
      const hymn = songListHymn(data);
      return {
        id: data.id,
        title: data.title,
        ...(data.score ? {score: true as const} : {}),
        slideCount: songSlidesOf(data).length,
        access,
        usedBy: services
          .filter(service => usesSong(service.data, data.id))
          .map(service => ({id: service.data.id, name: service.data.name})),
        ...(folder === undefined ? {} : {folder}),
        ...(hymn === undefined ? {} : {hymn}),
      };
    })
    .sort(compareSongTitles);
}

// NOTE(0913vision): The documents are in memory already, so a list counts
// their items each time instead of keeping a count on save.
function itemCount({order}: Service | Template): number {
  return Math.min(
    order.filter(item => !isItemOfKind(item, 'header')).length,
    ENTRY_ITEM_COUNT_MAX,
    ENTRY_SAVED_AT_MAX,
  );
}

/** The 예배 순서 list, sorted by name. */
export function serviceEntries(
  services: ReadonlyArray<StoredDocument<Service>>,
): readonly ServiceEntry[] {
  return services
    .map(({data, access, savedAt}) => ({
      id: data.id,
      name: data.name,
      access,
      itemCount: itemCount(data),
      ...(savedAt === undefined
        ? {}
        : {savedAt: Math.min(ENTRY_SAVED_AT_MAX, Math.max(0, savedAt))}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/** The 템플릿 list by name. */
export function templateEntries(
  templates: ReadonlyArray<StoredDocument<Template>>,
): readonly TemplateEntry[] {
  return templates
    .map(({data, access, savedAt}) => ({
      id: data.id,
      name: data.name,
      access,
      itemCount: itemCount(data),
      ...(savedAt === undefined
        ? {}
        : {savedAt: Math.min(ENTRY_SAVED_AT_MAX, Math.max(0, savedAt))}),
    }))
    .sort((a, b) => TITLES.compare(a.name, b.name));
}

/** The song with its revision and file access, as the windows read it. */
export function songDocument({
  data,
  revision,
  access,
}: StoredDocument<Song>): SongDocument {
  return {song: data, revision, access};
}

/** The 예배 순서 with its revision and file access, as the windows read it. */
export function serviceDocument({
  data,
  revision,
  access,
}: StoredDocument<Service>): ServiceDocument {
  return {service: data, revision, access};
}

/** The template with its revision and file access, as the windows read it. */
export function templateDocument({
  data,
  revision,
  access,
}: StoredDocument<Template>): TemplateDocument {
  return {template: data, revision, access};
}

function usesSong(service: Service, songId: string): boolean {
  return service.order.some(
    item => isItemOfKind(item, 'song') && item.song === songId,
  );
}
