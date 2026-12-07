import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect, it} from 'vitest';
import {DEFAULT_BROADCAST_DETAILS} from '@core/schema/youtube/youtube';
import {
  THUMBNAIL_MAX_BYTES,
  type YoutubePreferences,
} from '@core/schema/youtube/youtubeIpc';
import {
  thumbnailBytes,
  youtubePreferencesFile,
} from '@main/youtube/preferences';

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/iLsAAAAASUVORK5CYII=';
const PREFERENCES: YoutubePreferences = {
  ...DEFAULT_BROADCAST_DETAILS,
  categoryName: '항목 A',
  thumbnail: {name: 'preview.png', mime: 'image/png', data: PNG},
};

it('reads broadcast defaults and persists edits while rejecting an invalid file', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'llp-youtube-preferences-'));
  try {
    const file = join(folder, 'preferences.json');
    const store = youtubePreferencesFile(file);
    expect(await store.read()).toEqual(DEFAULT_BROADCAST_DETAILS);
    await writeFile(
      file,
      JSON.stringify({...PREFERENCES, recordFromStart: false}),
    );
    expect(await store.read()).toEqual(PREFERENCES);
    await store.write(PREFERENCES);
    expect(await store.read()).toEqual(PREFERENCES);
    await expect(
      store.write({
        ...PREFERENCES,
        thumbnail: {
          name: 'preview.jpg',
          mime: 'image/jpeg',
          data: PNG,
        },
      }),
    ).rejects.toThrow('PNG');
    expect(await store.read()).toEqual(PREFERENCES);
    await writeFile(file, '{"category":""}');
    await expect(store.read()).rejects.toThrow('Invalid YouTube preferences');
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
});

it('caps decoded thumbnail bytes independently of the encoded length', () => {
  const buffer = Buffer.alloc(THUMBNAIL_MAX_BYTES + 1);
  Buffer.from(PNG, 'base64').copy(buffer);
  expect(() =>
    thumbnailBytes({
      name: 'large.png',
      mime: 'image/png',
      data: buffer.toString('base64'),
    }),
  ).toThrow('2MB');
});
