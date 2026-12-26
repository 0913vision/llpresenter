import {basename, extname} from 'node:path';
import {open} from 'node:fs/promises';

import {sameJson} from '@core/common/sameJson';
import {builtInTheme} from '@core/theme';
import {BUNDLE_LIMITS, parseBundleManifest} from '@core/schema/services/bundle';
import {
  hasSlides,
  isItemOfKind,
  parseService,
  serializeService,
  type Service,
} from '@core/schema/services/service';
import {
  songSlidesOf,
  parseSong,
  serializeSong,
  type Song,
} from '@core/schema/songs/song';
import {
  parseTheme,
  serializeTheme,
  type ThemeFile,
} from '@core/schema/screens/theme';
import {
  parseMediaList,
  serializeMediaList,
  type MediaList,
  type MediaItem,
} from '@core/schema/media/mediaList';
import type {Label} from '@core/schema/services/labels';
import type {Slide} from '@core/schema/slides/slide';
import type {LoadedFile} from '@core/schema/common/fileFormat';
import type {Result} from '@core/common/result';
import {readArchive, writeArchive, BundleSizeError} from './archive';

export interface Contents {
  readonly service: Service | null;
  readonly labels: readonly Label[];
  readonly songs: readonly Song[];
  readonly themes: readonly ThemeFile[];
  readonly media: readonly MediaItem[];
}
export interface Bundle extends Contents {
  readonly files: ReadonlyMap<string, Buffer>;
}

function checked<T>(result: Result<T, unknown>): T {
  if (!result.ok) throw new Error('Invalid bundle document');
  return result.value;
}

function document<T>(loaded: LoadedFile<T>) {
  if (loaded.access !== 'editable' || loaded.dropped.length) {
    throw new Error('Invalid bundle document');
  }
  return loaded.data;
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing bundle dependency');
  return value;
}

/** Follow stored slides as well as the linked library versions. Theme successors
 * may form cycles, so visit each theme once. */
export function dependencies(
  source: Contents,
  bundled: ReadonlySet<string>,
): Contents {
  const songs = new Map(source.songs.map(song => [song.id, song]));
  const themes = new Map<string, ThemeFile>(
    source.themes.map(theme => [theme.id, theme]),
  );
  const media = new Map(source.media.map(item => [item.id, item]));
  const neededLabels = new Set<string>();
  const neededSongs = new Set<Song>();
  const neededThemes = new Set<ThemeFile>();
  const neededMedia = new Set<MediaItem>();
  function picture(id: MediaItem['id']) {
    if (!bundled.has(id)) neededMedia.add(required(media.get(id)));
  }
  function slides(list: readonly Slide[]) {
    for (const slide of list) {
      if (slide.label) neededLabels.add(slide.label);
      for (const frame of Object.keys(slide.elementFrames ?? {})) {
        const theme = themes.get(frame.slice(0, frame.indexOf(':')));
        if (theme) neededThemes.add(theme);
      }
      if (slide.background?.kind === 'media') picture(slide.background.media);
      neededThemes.add(
        required(themes.get(slide.theme) ?? builtInTheme(slide.theme)),
      );
    }
  }
  if (source.service) {
    for (const item of source.service.order) {
      if (isItemOfKind(item, 'song')) {
        neededSongs.add(required(songs.get(item.song)));
      }
      if (isItemOfKind(item, 'media')) picture(item.media);
      if (hasSlides(item)) {
        slides(item.slides);
        item.overlays?.forEach(({content}) => {
          if ('media' in content) picture(content.media);
        });
      }
    }
  } else for (const song of source.songs) neededSongs.add(song);
  for (const song of neededSongs) slides(songSlidesOf(song));
  for (const theme of neededThemes) {
    if (theme.then) {
      neededThemes.add(
        required(themes.get(theme.then) ?? builtInTheme(theme.then)),
      );
    }
    if (theme.background.kind === 'media') picture(theme.background.media);
    for (const screen of [
      ...Object.values(theme.screens),
      ...Object.values(theme.others ?? {}),
    ]) {
      if (screen.mode !== 'own') continue;
      for (const element of screen.elements.filter(
        row => row.kind === 'picture',
      )) {
        picture(element.media);
      }
    }
  }
  return {
    service: source.service,
    labels: source.labels.filter(label => neededLabels.has(label.name)),
    songs: [...neededSongs],
    themes: [...neededThemes].filter(
      theme => !sameJson(theme, builtInTheme(theme.id)),
    ),
    media: [...neededMedia],
  };
}

export async function readBounded(file: string, limit: number) {
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new BundleSizeError();
    const bytes = Buffer.alloc(stat.size);
    if ((await handle.read(bytes)).bytesRead !== bytes.length) {
      throw new Error('Incomplete file');
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

export async function encodeBundle(
  source: Contents,
  appVersion: string,
  fileOf: (id: string) => string | null,
) {
  const files = new Map<string, Buffer>();
  const manifest = checked(
    parseBundleManifest({
      format: 'llbundle',
      schemaVersion: 1,
      appVersion,
      service: source.service?.id ?? null,
      songs: source.songs.map(song => song.id),
      labels: source.labels,
    }),
  );
  files.set('bundle.json', Buffer.from(JSON.stringify(manifest)));
  if (source.service) {
    const path = `Services/${source.service.id}.llservice`;
    files.set(
      path,
      Buffer.from(checked(serializeService(source.service, path))),
    );
  }
  for (const song of source.songs) {
    const path = `Songs/${song.id}.llsong`;
    files.set(path, Buffer.from(checked(serializeSong(song, path))));
  }
  for (const theme of source.themes) {
    const path = `themes/${theme.id}.lltheme`;
    files.set(path, Buffer.from(checked(serializeTheme(theme, path))));
  }
  const items: MediaItem[] = [];
  let remaining = BUNDLE_LIMITS.inflatedBytes;
  for (const item of source.media) {
    const path = fileOf(item.id);
    if (!path) throw new Error('Missing media');
    const file = item.id + extname(basename(path));
    const data = await readBounded(
      path,
      Math.min(BUNDLE_LIMITS.file, remaining),
    );
    remaining -= data.length;
    files.set(`Media/${file}`, data);
    items.push({...item, file, size: data.length});
  }
  const list: MediaList = {
    format: 'llmedia',
    schemaVersion: 1,
    items,
    playlists: [],
    audioPlaylists: [],
  };
  files.set(
    'media.json',
    Buffer.from(checked(serializeMediaList(list, 'media.json'))),
  );
  return writeArchive(files);
}

export function decodeBundle(
  bytes: Buffer,
  bundled: ReadonlySet<string>,
): Bundle {
  const files = readArchive(bytes);
  const text = (path: string) => {
    const data = required(files.get(path));
    files.delete(path);
    return new TextDecoder('utf-8', {fatal: true}).decode(data);
  };
  const manifest = checked(
    parseBundleManifest(JSON.parse(text('bundle.json'))),
  );
  const servicePath = `Services/${manifest.service}.llservice`;
  const service = manifest.service
    ? document(checked(parseService(text(servicePath), servicePath)))
    : null;
  if (service && service.id !== manifest.service) {
    throw new Error('Wrong service');
  }
  const songs = manifest.songs.map(id => {
    const path = `Songs/${id}.llsong`;
    const song = document(checked(parseSong(text(path), path)));
    if (song.id !== id) throw new Error('Wrong song');
    return song;
  });
  const themes: ThemeFile[] = [];
  for (const path of files.keys()) {
    if (!path.startsWith('themes/')) continue;
    const theme = document(checked(parseTheme(text(path), path)));
    if (path !== `themes/${theme.id}.lltheme`) throw new Error('Wrong theme');
    themes.push(theme);
  }
  const list = document(
    checked(parseMediaList(text('media.json'), 'media.json')),
  );
  const media = list.items;
  const data = new Map<string, Buffer>();
  for (const item of media) {
    const path = `Media/${item.file}`;
    if (
      bundled.has(item.id) ||
      (item.internal &&
        (item.kind !== 'image' ||
          item.name !== '' ||
          !/^\.(jpg|jpeg|png|webp)$/iu.test(extname(item.file)))) ||
      !path.startsWith(`Media/${item.id}`) ||
      item.file !== item.id + extname(item.file)
    ) {
      throw new Error('Wrong media');
    }
    const bytes = required(files.get(path));
    if (bytes.length !== item.size) throw new Error('Invalid media size');
    data.set(item.id, bytes);
    files.delete(path);
  }
  const contents = {
    service,
    songs,
    themes,
    media,
    labels: manifest.labels ?? [],
  };
  const used = dependencies(contents, bundled);
  if (
    files.size ||
    list.playlists.length ||
    list.audioPlaylists.length ||
    list.removed?.length ||
    used.labels.length !== contents.labels.length ||
    used.songs.length !== songs.length ||
    used.themes.length !== themes.length ||
    used.media.length !== media.length
  ) {
    throw new Error('Unexpected bundle contents');
  }
  return {...contents, files: data};
}
