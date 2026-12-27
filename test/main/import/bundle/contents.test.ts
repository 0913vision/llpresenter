import {expect, it} from 'vitest';
import {themeWithPicture} from '@fixtures/core/themeOutput';
import {
  serviceFile,
  songFile,
  SUNDAY,
  SONG,
} from '@fixtures/main/store/contentStoreFixtures';
import {itemId} from '@fixtures/main/store/testFiles';
import {createMediaId, createThemeId} from '@core/schema/common/ids';
import {
  dependencies,
  encodeBundle,
  decodeBundle,
} from '@main/import/bundle/contents';
import {readArchive, writeArchive} from '@main/import/bundle/archive';
import {parseBundleManifest} from '@core/schema/services/bundle';

const theme = {...themeWithPicture(), id: createThemeId(itemId(20))};
const media = createMediaId(itemId(21));
const song = songFile().data;
const slides = song.slides.map(slide => ({
  ...slide,
  theme: theme.id,
  background: {kind: 'media', media},
}));
const service = serviceFile(SUNDAY, [
  {id: itemId(1), kind: 'song', name: song.title, song: SONG, slides},
  {id: itemId(2), kind: 'media', name: 'Video', media, slides: []},
]).data;
const source = {service, songs: [], themes: [theme], labels: [], media: []};
const bundled = new Set<string>();

it('keeps the order and counts each missing media id once', async () => {
  const contents = dependencies(source, bundled);
  const {bytes, missingMedia} = await encodeBundle(contents, '1', () => null);
  expect(missingMedia).toBe(2);
  expect(decodeBundle(bytes, bundled)).toMatchObject({
    service,
    songs: [],
    themes: [theme],
    media: [],
  });
  const files = readArchive(bytes);
  const parsed = parseBundleManifest(
    JSON.parse(String(files.get('bundle.json'))),
  );
  if (!parsed.ok || !parsed.value.missing) throw new Error('Missing manifest');
  const manifest = parsed.value;
  expect(manifest.missing).toEqual({
    songs: [SONG],
    media: [media, '00000000-0000-4000-8000-000000000601'],
  });
  const ids = parsed.value.missing.media;
  for (const missing of [
    undefined,
    {songs: [SONG], media: [media]},
    {songs: [], media: ids},
    {songs: [SONG], media: [...ids, itemId(22)]},
  ]) {
    files.set(
      'bundle.json',
      Buffer.from(JSON.stringify({...manifest, missing})),
    );
    expect(() => decodeBundle(writeArchive(files), bundled)).toThrow();
  }
});

it('preserves a selected song background and excludes built-in pictures from the count', async () => {
  const builtIn = new Set(['00000000-0000-4000-8000-000000000601']);
  const selected = songFile({...song, slides}).data;
  const contents = dependencies(
    {...source, service: null, songs: [selected]},
    builtIn,
  );
  const {bytes, missingMedia} = await encodeBundle(contents, '1', () => null);
  expect(missingMedia).toBe(1);
  expect(decodeBundle(bytes, builtIn).songs).toEqual([selected]);
  expect(() => decodeBundle(bytes, bundled)).toThrow();
});
