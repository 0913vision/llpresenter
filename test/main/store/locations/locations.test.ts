import {mkdir, rm, symlink} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {describe, expect, it, onTestFinished} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {
  confineLocations,
  DATA_FOLDER_NAME,
  readLocationFields,
  resolveLocations,
  type DataLocations,
  type LocationFields,
  isInside,
} from '@main/store/locations/locations';

const DOCUMENTS = resolve('/Users/operator/Documents');
const DEVELOPMENT = resolve('/llp-dev/data');
const IN_DEVELOPMENT = join(DEVELOPMENT, 'elsewhere');
const OUTSIDE = resolve('/Users/operator/Documents/LoveLight');

describe('resolveLocations', () => {
  it('puts the data folder in Documents by default', () => {
    const {locations, ignored} = resolveLocations(
      {},
      {documents: DOCUMENTS, developmentFolder: null},
    );

    const root = join(DOCUMENTS, DATA_FOLDER_NAME);
    expect(locations).toEqual({
      dataRoot: root,
      songs: join(root, 'Songs'),
      scores: join(root, 'Scores'),
      media: join(root, 'Media'),
      services: join(root, 'Services'),
      templates: join(root, 'Templates'),
      settings: join(root, 'Settings'),
      recovery: join(root, '.recovery'),
      backups: join(DOCUMENTS, 'LoveLightBackups'),
    });
    expect(ignored).toEqual([]);
  });

  it('puts the data folder inside LLP_USER_DATA in development', () => {
    const {locations} = resolveLocations(
      {},
      {documents: DOCUMENTS, developmentFolder: DEVELOPMENT},
    );

    expect(locations.dataRoot).toBe(join(DEVELOPMENT, DATA_FOLDER_NAME));
    expect(locations.backups).toBe(join(DEVELOPMENT, 'LoveLightBackups'));
    const folders = [
      locations.dataRoot,
      locations.songs,
      locations.scores,
      locations.media,
      locations.services,
      locations.templates,
      locations.settings,
      locations.recovery,
      locations.backups,
    ];
    for (const folder of folders) {
      expect(folder.startsWith(DEVELOPMENT)).toBe(true);
    }
  });

  it('never lets app.json send a development run outside LLP_USER_DATA', () => {
    const {locations, ignored} = resolveLocations(
      {dataRoot: OUTSIDE, songsPath: OUTSIDE, backupPath: IN_DEVELOPMENT},
      {documents: DOCUMENTS, developmentFolder: DEVELOPMENT},
    );

    expect(locations.dataRoot).toBe(join(DEVELOPMENT, DATA_FOLDER_NAME));
    expect(locations.songs).toBe(join(locations.dataRoot, 'Songs'));
    expect(locations.backups).toBe(IN_DEVELOPMENT);
    expect(ignored).toEqual(['dataRoot', 'songsPath']);
  });

  it('uses the folders app.json sets, and the defaults for empty ones', () => {
    const songs = resolve('/Volumes/찬양/곡');
    const {locations} = resolveLocations(
      {dataRoot: '', songsPath: songs, mediaPath: ''},
      {documents: DOCUMENTS, developmentFolder: null},
    );

    expect(locations.dataRoot).toBe(join(DOCUMENTS, DATA_FOLDER_NAME));
    expect(locations.songs).toBe(songs);
    expect(locations.media).toBe(join(locations.dataRoot, 'Media'));
  });

  it('ignores a folder that is not absolute', () => {
    const {locations, ignored} = resolveLocations(
      {mediaPath: 'media'},
      {documents: DOCUMENTS, developmentFolder: null},
    );

    expect(locations.media).toBe(join(locations.dataRoot, 'Media'));
    expect(ignored).toEqual(['mediaPath']);
  });
});

describe('readLocationFields', () => {
  const header = {format: 'llapp', schemaVersion: 1};

  it('reads the location fields of a valid file', () => {
    const config = {...header, dataRoot: OUTSIDE, mediaStrip: true};

    const read = readLocationFields(JSON.stringify(config), 'app.json');

    expect(read).toEqual({
      fields: {dataRoot: OUTSIDE},
      config,
      newer: false,
      problem: null,
    });
  });

  it('marks a file from a newer app version', () => {
    const read = readLocationFields(
      JSON.stringify({...header, schemaVersion: 99}),
      'app.json',
    );

    expect(read.newer).toBe(true);
    expect(read.problem).toBeNull();
  });

  it('keeps the location fields of a file that fails validation', () => {
    const read = readLocationFields(
      JSON.stringify({
        ...header,
        dataRoot: OUTSIDE,
        songsPath: 7,
        layout: {normal: {left: 'wide'}},
      }),
      'app.json',
    );

    expect(read.fields).toEqual({dataRoot: OUTSIDE});
    expect(read.problem).toMatchObject({
      kind: 'invalid',
      field: 'songsPath',
    });
  });

  it('gives no fields for text that is not JSON, and reports it', () => {
    const read = readLocationFields('{"dataRoot": ', 'app.json');

    expect(read.fields).toEqual({});
    expect(read.problem?.kind).toBe('json');
  });

  it('reads a file that starts with a byte order mark', () => {
    const text = `\uFEFF${JSON.stringify({...header, layout: []})}`;

    expect(readLocationFields(text, 'app.json').fields).toEqual({});
    expect(
      readLocationFields(
        `\uFEFF${JSON.stringify({dataRoot: OUTSIDE})}`,
        'app.json',
      ).fields,
    ).toEqual({dataRoot: OUTSIDE});
  });
});

async function linkFolder(target: string, link: string): Promise<void> {
  await symlink(target, link, 'junction');
  onTestFinished(() => rm(link, {force: true}));
}

function developmentLocations(
  developmentFolder: string,
  fields: LocationFields = {},
): DataLocations {
  return resolveLocations(fields, {documents: DOCUMENTS, developmentFolder})
    .locations;
}

describe('confineLocations', () => {
  it('passes folders inside LLP_USER_DATA, existing or not yet', async () => {
    const development = await makeTempDir();
    await mkdir(join(development, DATA_FOLDER_NAME, 'Songs'), {
      recursive: true,
    });
    const locations = developmentLocations(development);

    expect(await confineLocations(locations, development)).toEqual({
      ok: true,
      value: locations,
    });
  });

  it('passes a link that stays inside LLP_USER_DATA', async () => {
    const development = await makeTempDir();
    const real = join(development, 'real');
    await mkdir(real);
    const songs = join(development, 'songs-link');
    await linkFolder(real, songs);

    const confined = await confineLocations(
      developmentLocations(development, {songsPath: songs}),
      development,
    );

    expect(confined.ok).toBe(true);
  });

  it('refuses a data folder that is a junction to a folder outside', async () => {
    const development = await makeTempDir();
    const outside = await makeTempDir();
    await linkFolder(outside, join(development, DATA_FOLDER_NAME));

    const confined = await confineLocations(
      developmentLocations(development),
      development,
    );

    expect(confined).toMatchObject({
      ok: false,
      error: {field: 'dataRoot', file: join(development, DATA_FOLDER_NAME)},
    });
  });

  it('refuses a new folder below a junction that leads outside', async () => {
    const development = await makeTempDir();
    const outside = await makeTempDir();
    const link = join(development, 'link');
    await linkFolder(outside, link);
    const songs = join(link, 'not-yet', 'Songs');

    const confined = await confineLocations(
      developmentLocations(development, {songsPath: songs}),
      development,
    );

    expect(confined).toMatchObject({
      ok: false,
      error: {field: 'songs', file: songs},
    });
  });

  it('refuses a junction whose target does not exist', async () => {
    const development = await makeTempDir();
    const outside = await makeTempDir();
    await linkFolder(
      join(outside, 'missing'),
      join(development, DATA_FOLDER_NAME),
    );

    const confined = await confineLocations(
      developmentLocations(development),
      development,
    );

    expect(confined.ok).toBe(false);
  });

  it('checks nothing without a development folder', async () => {
    const locations = resolveLocations(
      {},
      {documents: DOCUMENTS, developmentFolder: null},
    ).locations;

    expect(await confineLocations(locations, null)).toEqual({
      ok: true,
      value: locations,
    });
  });
});

describe('isInside', () => {
  const base = resolve('library');

  it('counts the folder itself and what lies under it', () => {
    expect(isInside(base, base)).toBe(true);
    expect(isInside(join(base, 'Songs', 'a.llsong'), base)).toBe(true);
  });

  it('refuses a neighbour whose name only starts the same, a parent, and a path that climbs out', () => {
    expect(isInside(`${base}2`, base)).toBe(false);
    expect(isInside(resolve('.'), base)).toBe(false);
    expect(isInside(join(base, '..', 'other'), base)).toBe(false);
  });
});
