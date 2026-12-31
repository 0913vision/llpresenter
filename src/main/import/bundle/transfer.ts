import {join, basename, dirname, relative, sep} from 'node:path';
import {themeFonts} from '@core/theme';
import {IMPORTED_FOLDER} from '@core/media';
import {lstatSync} from 'node:fs';
import {freePath} from '../../base/files/freePath';
import {serializeSong} from '@core/schema/songs/song';
import {serializeService} from '@core/schema/services/service';
import type {BundleOperation, BundleReply} from '@core/schema/services/bundle';
import type {ContentStore} from '../../store/content/contentStore';
import type {MediaStore} from '../../store/media/mediaStore';
import {dependencies, type Bundle} from './contents';
import {remap} from './remap';
import {commitFiles, type Write} from './transaction';

function snapshot(content: ContentStore, media: MediaStore) {
  const settings = content.bundleSettings;
  const themes = settings?.get('themes');
  const labels = settings?.get('labels');
  if (!settings || themes?.name !== 'themes' || labels?.name !== 'labels') {
    throw new Error('Settings unavailable');
  }
  const list = media.get();
  const songs = content.storedSongs();
  return {
    settings,
    themes,
    labels,
    list,
    songs,
    source: {
      service: null,
      services: content.storedServices().map(row => row.data),
      songs: [...songs.values()].map(row => row.data),
      themes: themes.value.themes,
      labels: labels.value.labels,
      media: list.value.items,
      fileOf: (id: string) => media.fileOf(id),
    },
  };
}
export function exportContents(
  content: ContentStore,
  media: MediaStore,
  operation: Exclude<BundleOperation, {kind: 'import'}>,
) {
  const {source, songs, settings} = snapshot(content, media);
  const service =
    operation.kind === 'service'
      ? content.storedService(content.openServiceId ?? '')?.data
      : null;
  if (service === undefined) throw new Error('No service');
  const selected =
    operation.kind === 'songs'
      ? operation.songs.map(id => {
          const song = songs.get(id);
          if (!song) throw new Error('Missing song');
          return song.data;
        })
      : source.songs;
  return dependencies(
    {
      ...source,
      service: service
        ? {
            ...service,
            nextItemPreview:
              service.nextItemPreview ??
              settings.preferences().show.atLastSlide === 'nextItem',
          }
        : null,
      songs: selected,
    },
    new Set(media.pictures.map(row => row.id)),
  );
}

export function importContents(
  {content, media}: {content: ContentStore; media: MediaStore},
  bundle: Bundle,
  folder: string,
): Promise<BundleReply> {
  return content.inContentTurn(async () => {
    const {settings, themes, labels, list, source} = snapshot(content, media);
    await Promise.all([settings.flush(), media.flush()]);
    const added = await remap(bundle, source, folder);
    const locations = content.bundleLocations;
    const songs = added.songs.map(data => ({
      data,
      file: join(
        data.score ? locations.scores : locations.songs,
        `${data.id}.llsong`,
      ),
    }));
    const service = added.service
      ? {
          data: added.service,
          file: join(locations.services, `${added.service.id}.llservice`),
        }
      : null;
    const writes: Write[] = [];
    for (const {data, file} of songs) {
      const result = serializeSong(data, file);
      if (!result.ok) throw new Error('Invalid song');
      writes.push({file, data: result.value});
    }
    if (service) {
      const result = serializeService(service.data, service.file);
      if (!result.ok) throw new Error('Invalid service');
      writes.push({file: service.file, data: result.value});
    }
    const folders = new Set(
      added.media.map(item => (item.internal ? IMPORTED_FOLDER : folder)),
    );
    for (const path of folders) {
      let parent = locations.media;
      for (const segment of path.split('/')) {
        parent = join(parent, segment);
        const stat = lstatSync(parent, {throwIfNoEntry: false});
        if (stat && !stat.isDirectory()) {
          throw new Error('Invalid media folder');
        }
      }
    }
    const reserved = new Set<string>();
    const items = [];
    for (const item of added.media) {
      const data = added.files.get(item.id);
      if (!data) throw new Error('Missing media');
      const wanted = join(locations.media, item.file);
      const file = item.internal
        ? wanted
        : await freePath(dirname(wanted), basename(wanted), reserved);
      if (!file) throw new Error('No free media path');
      writes.push({file, data});
      items.push({
        ...item,
        file: relative(locations.media, file).split(sep).join('/'),
      });
    }
    const themeUpdate =
      added.themes.length || added.labels.length
        ? settings.prepareBundleSettings(added)
        : null;
    for (const {target, text} of themeUpdate?.writes ?? []) {
      writes.push({
        file: target.file,
        data: text,
        replace: target.kind === 'settings',
      });
    }
    const mediaUpdate = added.media.length
      ? media.prepareBundleMedia(items)
      : null;
    if (mediaUpdate) {
      writes.push({
        file: mediaUpdate.file,
        data: mediaUpdate.text,
        replace: true,
      });
    }
    await themeUpdate?.preserve();
    await mediaUpdate?.preserve();
    await commitFiles(
      writes,
      () => {
        if (
          media.get() !== list ||
          settings.get('themes') !== themes ||
          settings.get('labels') !== labels
        ) {
          throw new Error('Library changed during import');
        }
      },
      () => {
        themeUpdate?.publish();
        mediaUpdate?.publish();
        content.publishBundle(songs, service);
      },
    );
    return {
      kind: 'imported',
      service: service?.data.id ?? null,
      songs: songs.length,
      themes: added.themes.length,
      // NOTE(0913vision): The archive also contains themes reused from the library.
      themeFonts: [...new Set(bundle.themes.flatMap(themeFonts))],
      media: added.media.length,
    };
  });
}
