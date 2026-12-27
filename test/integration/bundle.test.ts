import {join} from 'node:path';
import {readFile, readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {it, expect, onTestFinished, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {
  serviceFile,
  songFile,
  SONG,
  SUNDAY,
} from '@fixtures/main/store/contentStoreFixtures';
import {itemId, writeJson} from '@fixtures/main/store/testFiles';
import {createMediaId, createThemeId} from '@core/schema/common/ids';
import {hasSlides, isItemOfKind} from '@core/schema/services/service';
import {importedSlideFile} from '@core/media';
import {builtInTheme} from '@core/theme';
import {loadStore} from '@main/store/locations/fileStore';
import {openAppConfig} from '@main/store/locations/appConfigFile';
import {openSettingsStore} from '@main/store/settings/settingsStore';
import {openMediaStore} from '@main/store/media/mediaLoader';
import {openContent} from '@main/store/content/openContent';
import {SaveFailures} from '@main/store/files/saveFailures';
import {exportContents, importContents} from '@main/import/bundle/transfer';
import {decodeBundle, encodeBundle} from '@main/import/bundle/contents';
import {readArchive, writeArchive} from '@main/import/bundle/archive';

vi.mock('electron', () => ({BrowserWindow: {getAllWindows: () => []}}));

const mediaId = createMediaId(itemId(71));
const internalId = createMediaId(itemId(73));
const themeId = createThemeId(itemId(72));
const folder = '가져온 미디어/예배';
const picture = Buffer.from('picture');

async function library(seed: boolean | 'service-only' = false) {
  const root = await makeTempDir();
  const log = recordingLogger();
  const appConfig = await openAppConfig({file: join(root, 'app.json'), log});
  const load = async () => {
    const result = await loadStore({
      documents: root,
      developmentFolder: root,
      appConfig,
    });
    if (!result.ok) throw new Error(result.error.message);
    return result.value;
  };
  const locations = (await load()).locations;
  if (seed) {
    const song = songFile().data;
    const first = song.slides[0];
    if (!first) throw new Error('Missing slide');
    const theme = builtInTheme(first.theme);
    if (!theme) throw new Error('Missing theme');
    const slides = [
      {
        ...first,
        theme: themeId,
        label: '점검',
        background: {kind: 'media', media: internalId},
      },
      {...song.slides[1], label: '전주'},
      ...song.slides.slice(2),
    ];
    const service = serviceFile(SUNDAY, [
      {id: itemId(1), name: song.title, kind: 'song', song: SONG, slides},
      ...(seed === 'service-only'
        ? [
            {
              id: itemId(2),
              kind: 'media',
              name: 'Video',
              media: mediaId,
              slides: [],
            },
          ]
        : []),
    ]).data;
    if (seed === true) {
      await writeJson(join(locations.songs, `${SONG}.llsong`), {
        ...song,
        slides,
      });
    }
    await writeJson(join(locations.services, `${SUNDAY}.llservice`), service);
    await writeJson(join(locations.settings, 'themes', `${themeId}.lltheme`), {
      ...theme,
      id: themeId,
      background: {kind: 'media', media: mediaId},
    });
    await writeJson(join(locations.settings, 'preferences.json'), {
      format: 'llsettings.preferences',
      schemaVersion: 1,
      show: {atLastSlide: 'nextItem'},
    });
    await writeJson(join(locations.settings, 'labels.json'), {
      format: 'llsettings.labels',
      schemaVersion: 1,
      labels: [
        {name: '점검', color: '#112233'},
        {name: '전주', color: 'none'},
        {name: '미사용', color: 'none'},
      ],
    });
    if (seed === true) {
      await writeJson(join(locations.settings, 'media.json'), {
        format: 'llmedia',
        schemaVersion: 1,
        items: [
          {
            id: internalId,
            internal: true,
            name: '',
            kind: 'image',
            size: picture.length,
            file: importedSlideFile(internalId, '.jpg'),
          },
          {
            id: mediaId,
            name: '사진',
            kind: 'image',
            size: picture.length,
            file: '사진.png',
          },
        ],
        playlists: [],
        audioPlaylists: [],
      });
      await writeJson(join(locations.media, '사진.png'), picture.toString());
      await writeJson(
        join(locations.media, importedSlideFile(internalId, '.jpg')),
        picture.toString(),
      );
    }
  }
  const store = await load();
  const settings = await openSettingsStore(store, log);
  const {store: media} = await openMediaStore(store, {settings, log});
  const failures = new SaveFailures({log});
  const opened = await openContent(Promise.resolve(store), log, {
    settings: Promise.resolve(settings),
    media: Promise.resolve(media),
    failures,
  });
  if (!opened) throw new Error('Missing content');
  const {content} = opened;
  onTestFinished(async () => {
    opened.removeSettings();
    opened.feed.dispose();
    await content.flush();
    content.dispose();
    await settings.dispose();
    await media.dispose();
    failures.dispose();
  });
  return {content, media, locations, settings};
}

async function exportService(source: Awaited<ReturnType<typeof library>>) {
  const contents = exportContents(source.content, source.media, {
    kind: 'service',
  });
  const {bytes} = await encodeBundle(contents, '1.0.0', id =>
    source.media.fileOf(id),
  );
  return decodeBundle(bytes, new Set());
}

it('imports service-only slides and deleted media references with or without a local song', async () => {
  const source = await library('service-only');
  const bundle = await exportService(source);
  expect(bundle.songs).toEqual([]);
  expect(bundle.media).toEqual([]);
  expect(bundle.labels).toHaveLength(2);
  for (const target of [await library(), await library(true)]) {
    const localSong = target.content.storedSongs().get(SONG);
    const reply = await importContents(target, bundle, folder);
    if (reply.kind !== 'imported' || !reply.service) {
      throw new Error('Missing service');
    }
    expect(reply).toMatchObject({songs: 0, media: 0});
    const order = target.content.storedService(reply.service)?.data.order;
    expect(order?.map(({id, ...item}) => item)).toEqual(
      bundle.service?.order.map(({id, ...item}) => item),
    );
    expect(target.content.storedSongs().get(SONG)).toEqual(localSong);
  }
});

it('rejects a missing listed file even with declared omissions', async () => {
  const source = await library(true);
  const contents = exportContents(source.content, source.media, {
    kind: 'service',
  });
  const {bytes, missingMedia} = await encodeBundle(contents, '1', id =>
    id === mediaId ? null : source.media.fileOf(id),
  );
  expect(missingMedia).toBe(1);
  expect(decodeBundle(bytes, new Set()).media).toHaveLength(1);
  const files = readArchive(bytes);
  files.delete(`Media/${internalId}.jpg`);
  expect(() => decodeBundle(writeArchive(files), new Set())).toThrow();
});

it('preserves the service slides, linked song, custom theme and picture in an empty library', async () => {
  const source = await library(true);
  const bundle = await exportService(source);
  const {content, media, settings, locations} = await library();
  const reply = await importContents({content, media}, bundle, folder);
  expect(reply).toMatchObject({
    kind: 'imported',
    songs: 1,
    themes: 1,
    media: 2,
  });
  expect(content.openServiceId).toBeNull();
  const copy = content.storedServices()[0]?.data;
  const original = source.content.storedService(SUNDAY)?.data;
  expect(copy?.id).not.toBe(SUNDAY);
  expect(copy?.order[0]?.id).not.toBe(original?.order[0]?.id);
  const row = copy?.order[0];
  const before = original?.order[0];
  if (!row || !before || !hasSlides(row) || !hasSlides(before)) {
    throw new Error('Missing slides');
  }
  expect(row.slides).toEqual(before.slides);
  expect(copy.nextItemPreview).toBe(true);
  expect(settings.preferences().show.atLastSlide).toBe('stop');
  if (!isItemOfKind(row, 'song')) throw new Error('Missing linked song');
  expect(content.storedSongs().has(row.song)).toBe(true);
  const themes = settings.get('themes');
  const labels = settings.get('labels');
  if (themes.name !== 'themes' || labels.name !== 'labels') {
    throw new Error('Missing settings');
  }
  expect(labels.value.labels.at(-1)).toEqual({name: '점검', color: '#112233'});
  expect(
    labels.value.labels.filter(label => label.name.startsWith('전주')),
  ).toEqual([{name: '전주', color: '#7D8FD6'}]);
  expect(row.slides[1]?.label).toBe('전주');
  expect(content.storedSongs().get(row.song)?.data.slides[1]?.label).toBe(
    '전주',
  );
  expect(labels.value.labels.some(label => label.name === '미사용')).toBe(
    false,
  );
  for (const slide of row.slides) {
    const theme = themes.value.themes.find(entry => entry.id === slide.theme);
    if (!theme) throw new Error('Missing theme');
    if (slide.label) {
      expect(
        labels.value.labels.some(label => label.name === slide.label),
      ).toBe(true);
    }
    if (slide.background?.kind === 'media') {
      expect(media.fileOf(slide.background.media)).toBeTruthy();
    }
    if (theme.background.kind === 'media') {
      expect(media.fileOf(theme.background.media)).toBeTruthy();
    }
  }
  const internal = media.get().value.items.find(item => item.id === internalId);
  expect(internal).toMatchObject({
    internal: true,
    name: '',
    file: importedSlideFile(internalId, '.jpg'),
  });
  expect(
    await readFile(
      join(locations.media, importedSlideFile(internalId, '.jpg')),
    ),
  ).toEqual(picture);
  expect(content.storedSongs().get(SONG)?.data).toEqual(
    source.content.storedSongs().get(SONG)?.data,
  );
  expect(
    exportContents(content, media, {kind: 'songs', songs: [SONG]}).themes,
  ).toEqual(bundle.themes);
  expect(await readFile(media.fileOf(mediaId) ?? '')).toEqual(picture);
  expect(await importContents({content, media}, bundle, folder)).toMatchObject({
    songs: 0,
    media: 0,
    themes: 0,
  });
  expect(content.storedServices()).toHaveLength(2);
});

it('keeps the local label color and order when the imported name already exists', async () => {
  const bundle = await exportService(await library(true));
  const {content, media, settings} = await library();
  const labels = settings.get('labels');
  if (labels.name !== 'labels') throw new Error('Missing labels');
  const result = await settings.apply({
    type: 'settings.update',
    name: 'labels',
    baseRevision: labels.revision,
    value: {
      ...labels.value,
      labels: [...labels.value.labels, {name: '점검', color: 'none'}],
    },
  });
  expect(result.ok).toBe(true);
  await importContents({content, media}, bundle, folder);
  const row = content.storedServices()[0]?.data.order[0];
  if (!row || !isItemOfKind(row, 'song')) throw new Error('Missing song');
  const name = row.slides[0]?.label;
  expect(name).toBe('점검');
  expect(content.storedSongs().get(row.song)?.data.slides[0]?.label).toBe(name);
  const updated = settings.get('labels');
  if (updated.name !== 'labels') throw new Error('Missing labels');
  expect(updated.value.labels).toContainEqual({name: '점검', color: 'none'});
  expect(updated.value.labels).toEqual([
    ...labels.value.labels,
    {name: '점검', color: 'none'},
  ]);
  await importContents({content, media}, bundle, folder);
  expect(settings.get('labels')).toEqual(updated);
});

it('reuses matching documents and redirects the imported order after a lyric edit', async () => {
  const source = await library(true);
  const {content, media} = source;
  const bundle = await exportService(source);
  expect(await importContents({content, media}, bundle, folder)).toMatchObject({
    songs: 0,
    media: 0,
    themes: 0,
  });
  const song = content.storedSongs().get(SONG);
  if (!song) throw new Error('Missing song');
  const changed = {
    ...song.data,
    slides: song.data.slides.map(slide => ({
      ...slide,
      texts: {...slide.texts, main: '수정'},
    })),
  };
  const result = await content.apply({
    type: 'song.update',
    song: changed,
    baseRevision: song.revision,
  });
  expect(result.ok).toBe(true);
  const imported = await importContents({content, media}, bundle, folder);
  if (imported.kind !== 'imported' || !imported.service) {
    throw new Error('Missing service');
  }
  const item = content.storedService(imported.service)?.data.order[0];
  if (!item || !isItemOfKind(item, 'song')) throw new Error('Missing link');
  expect(item.song).not.toBe(SONG);
  expect(content.storedSongs().get(item.song)?.data.slides).toEqual(
    song.data.slides,
  );
  expect(content.storedSongs().get(SONG)?.data.slides).toEqual(changed.slides);
  expect(await importContents({content, media}, bundle, folder)).toMatchObject({
    songs: 0,
    media: 0,
    themes: 0,
  });
  expect(content.storedSongs().size).toBe(2);
});

it('rolls back staged documents and leaves an occupied destination untouched', async () => {
  const bundle = await exportService(await library(true));
  const {content, media, locations} = await library();
  const occupied = join(locations.songs, `${SONG}.llsong`);
  await writeJson(occupied, 'existing');
  const before = await readdir(locations.dataRoot);
  await expect(
    importContents({content, media}, bundle, folder),
  ).rejects.toThrow();
  expect(await readFile(occupied, 'utf8')).toBe('existing');
  expect(content.storedServices()).toHaveLength(0);
  expect(content.storedSongs().size).toBe(0);
  expect(media.get().value.items).toHaveLength(0);
  expect(await readdir(locations.dataRoot)).toEqual(before);
  for (const path of [locations.services, locations.media]) {
    if (existsSync(path)) expect(await readdir(path)).toEqual([]);
  }
});
