import {mkdir, readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it, onTestFinished} from 'vitest';
import {contentEndpoints} from '@contracts/ipc/content';
import {libraryEndpoints} from '@contracts/ipc/library';
import {parseLibrarySearchResult} from '@core/schema/songs/librarySearch';
import {slideOf} from '@fixtures/core/slides';
import {DATA_FOLDER_NAME} from '@main/store/locations/locations';
import {
  ask,
  askForService,
  developmentContext,
  mockLog,
  register,
  songDocument,
} from '@fixtures/main/store/registerFixtures';
import {
  HYMN_ONE_ID,
  SUNDAY_ID,
  hymnOne,
  itemId,
  service,
  writeJson,
} from '@fixtures/main/store/testFiles';

const OTHER_ID = itemId(12);
const SOURCE_FOLDER = '첫 번째';
const OTHER_FOLDER = '두 번째';
const RENAMED_FOLDER = '바꾼 이름';

function edit(value: unknown) {
  return ask(contentEndpoints.edit.channel, value);
}

function listFolders() {
  return ask(libraryEndpoints.folders.channel);
}

describe('song folders in the store', () => {
  it('creates the fixed folder once and refuses edits to it', async () => {
    const context = await developmentContext();
    const root = join(context.appDataFolder, DATA_FOLDER_NAME, 'Songs');
    await mkdir(join(root, '찬송가'), {recursive: true});
    const store = await register(mockLog(), context, () => true);
    expect(await listFolders()).toEqual(['hymns', '찬송가']);
    for (const command of [
      {type: 'library.folder.delete', folder: 'hymns', confirmed: true},
      {type: 'library.folder.rename', folder: 'hymns', name: 'other'},
      {type: 'library.folder.sort', folder: 'hymns', sort: 'title'},
      {type: 'library.folder.create', name: 'HYMNS'},
    ]) {
      expect(await edit(command)).toMatchObject({ok: false});
    }
    await store.dispose();
    const reopened = await register(mockLog(), context, () => true);
    expect(await listFolders()).toEqual(['hymns', '찬송가']);
    await reopened.dispose();
  });
  it('persists folder sort through rename and restart', async () => {
    const context = await developmentContext();
    const store = await register(mockLog(), context, () => true);
    expect(
      await edit({
        type: 'library.folder.create',
        name: SOURCE_FOLDER,
        sort: 'hymn',
      }),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.rename',
        folder: SOURCE_FOLDER,
        name: RENAMED_FOLDER,
      }),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.create',
        name: OTHER_FOLDER,
        sort: 'title',
      }),
    ).toMatchObject({ok: true});
    await store.dispose();
    const root = join(context.appDataFolder, DATA_FOLDER_NAME, 'Settings');
    expect(
      JSON.parse(await readFile(join(root, 'preferences.json'), 'utf8')),
    ).toMatchObject({
      libraryFolderSorts: [{folder: RENAMED_FOLDER, sort: 'hymn'}],
    });
  });
  it('lists all songs by title and preserves inferred hymn numbers', async () => {
    const context = await developmentContext();
    const root = join(context.appDataFolder, DATA_FOLDER_NAME, 'Songs');
    const rows = [
      {id: itemId(1), title: '지금까지 지내온 것', folder: SOURCE_FOLDER},
      {id: itemId(2), title: '가상 찬양 10'},
      {id: itemId(3), title: '가상 찬양 2'},
      {
        id: itemId(4),
        title: '전능왕 오셔서',
        folder: SOURCE_FOLDER,
        titleSlide: slideOf(4, 'songTitle', {
          hymn: {hymnal: 'new', number: 10},
        }),
      },
    ];
    for (const {folder, ...row} of rows) {
      await writeJson(join(root, folder ?? '', `${row.id}.llsong`), {
        ...hymnOne(),
        ...row,
        schemaVersion: 2,
      });
    }
    const store = await register(mockLog(), context, () => true);
    expect(await ask(contentEndpoints.songs.list.channel)).toMatchObject([
      {id: itemId(3)},
      {id: itemId(2)},
      {id: itemId(4), folder: SOURCE_FOLDER, hymn: {hymnal: 'new', number: 10}},
      {
        id: itemId(1),
        folder: SOURCE_FOLDER,
        hymn: {hymnal: 'new', number: 301},
      },
    ]);
    await store.dispose();
  });
  it('moves files, reopens the library and service, and searches both folders', async () => {
    const context = await developmentContext();
    const data = join(context.appDataFolder, DATA_FOLDER_NAME);
    const root = join(data, 'Songs');
    const file = 'existing.llsong';
    const original = join(root, file);
    const serviceFile = join(data, 'Services', 'service.llservice');
    await writeJson(original, hymnOne());
    await writeJson(join(root, OTHER_FOLDER, 'other.llsong'), {
      ...hymnOne(),
      id: OTHER_ID,
      title: '두 번째 곡',
    });
    await writeJson(
      serviceFile,
      service(SUNDAY_ID, '2026-11-01T11:00', [
        {id: itemId(1), kind: 'song', name: '예배의 곡', song: HYMN_ONE_ID},
      ]),
    );
    const bytes = await readFile(original);
    const serviceBefore = await readFile(serviceFile);
    const store = await register(mockLog(), context, () => true);
    expect(await listFolders()).toEqual(['hymns', OTHER_FOLDER]);
    expect(await ask(contentEndpoints.songs.list.channel)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: HYMN_ONE_ID,
          usedBy: [{id: SUNDAY_ID, name: '주일 예배'}],
        }),
      ]),
    );
    const opened = await askForService();
    expect(opened).toMatchObject({rows: [{id: itemId(1), song: HYMN_ONE_ID}]});
    expect(
      await edit({
        type: 'library.folder.move',
        folder: SOURCE_FOLDER,
        songs: [HYMN_ONE_ID],
      }),
    ).toMatchObject({ok: false});
    expect(await readFile(original)).toEqual(bytes);
    expect(
      await edit({type: 'library.folder.create', name: SOURCE_FOLDER}),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.move',
        folder: SOURCE_FOLDER,
        songs: [HYMN_ONE_ID],
      }),
    ).toMatchObject({ok: true});
    expect(await readFile(join(root, SOURCE_FOLDER, file))).toEqual(bytes);
    await expect(readFile(original)).rejects.toMatchObject({code: 'ENOENT'});
    expect(await askForService()).toEqual(opened);
    await store.dispose();

    const reopened = await register(mockLog(), context, () => true);
    const {registerLibrarySearch} = await import('@main/search/register');
    const stop = registerLibrarySearch(reopened.songs, mockLog());
    onTestFinished(stop);
    const search = parseLibrarySearchResult(
      await ask(libraryEndpoints.search.channel, {query: '찬송'}),
    );
    if (!search.ok) throw new Error(search.error.message);
    expect(search.value.matches.map(match => match.songId).sort()).toEqual(
      [HYMN_ONE_ID, OTHER_ID].sort(),
    );
    expect(
      await ask(libraryEndpoints.search.channel, {query: '없는 노래'}),
    ).toMatchObject({matches: []});
    expect(await askForService()).toEqual(opened);
    expect(await readFile(serviceFile)).toEqual(serviceBefore);
    expect(await ask(contentEndpoints.songs.list.channel)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({id: HYMN_ONE_ID, folder: SOURCE_FOLDER}),
        expect.objectContaining({id: OTHER_ID, folder: OTHER_FOLDER}),
      ]),
    );
  });

  it('checks a batch before moving, saves edits in the new folder, and removes folders safely', async () => {
    const context = await developmentContext();
    const root = join(context.appDataFolder, DATA_FOLDER_NAME, 'Songs');
    await writeJson(join(root, 'one.llsong'), hymnOne());
    await writeJson(join(root, 'two.llsong'), {
      ...hymnOne(),
      id: OTHER_ID,
      title: '다른 곡',
    });
    await mkdir(join(root, SOURCE_FOLDER));
    const store = await register(mockLog(), context, () => true);
    await listFolders();
    await writeJson(
      join(root, SOURCE_FOLDER, 'two.llsong'),
      'unrelated contents',
    );
    const move = {
      type: 'library.folder.move',
      folder: SOURCE_FOLDER,
      songs: [HYMN_ONE_ID, OTHER_ID],
    };
    expect(await edit(move)).toMatchObject({ok: false});
    expect(await readdir(root)).toEqual(
      expect.arrayContaining(['one.llsong', 'two.llsong']),
    );
    expect(
      await readFile(join(root, SOURCE_FOLDER, 'two.llsong'), 'utf8'),
    ).toBe('unrelated contents');
    expect(
      await edit({
        type: 'library.folder.delete',
        folder: SOURCE_FOLDER,
        confirmed: true,
      }),
    ).toMatchObject({ok: false});
    expect(
      await edit({type: 'library.folder.create', name: OTHER_FOLDER}),
    ).toMatchObject({ok: true});
    expect(await edit({...move, folder: OTHER_FOLDER})).toMatchObject({
      ok: true,
    });
    expect(
      await edit({
        type: 'library.folder.rename',
        folder: OTHER_FOLDER,
        name: SOURCE_FOLDER,
      }),
    ).toMatchObject({ok: false});
    expect(
      await edit({
        type: 'library.folder.rename',
        folder: OTHER_FOLDER,
        name: RENAMED_FOLDER,
      }),
    ).toMatchObject({ok: true});
    const {song, revision} = await songDocument(HYMN_ONE_ID);
    expect(
      await edit({
        type: 'song.update',
        song: {...song, title: '제목 변경'},
        baseRevision: revision,
      }),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.delete',
        folder: RENAMED_FOLDER,
        confirmed: false,
      }),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
    expect(
      JSON.parse(
        await readFile(join(root, RENAMED_FOLDER, 'one.llsong'), 'utf8'),
      ),
    ).toHaveProperty('title', '제목 변경');
    expect(
      await edit({...move, folder: null, songs: [HYMN_ONE_ID]}),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.delete',
        folder: RENAMED_FOLDER,
        confirmed: true,
      }),
    ).toMatchObject({ok: true});
    expect(await readdir(root)).toEqual(
      expect.arrayContaining(['one.llsong', 'two.llsong']),
    );
    expect(await listFolders()).toEqual(['hymns', SOURCE_FOLDER]);
    const restore = {
      type: 'library.folder.restore',
      name: RENAMED_FOLDER,
      sort: 'title',
      songs: [OTHER_ID],
    };
    expect(await edit({...restore, songs: [OTHER_ID, OTHER_ID]})).toMatchObject(
      {ok: false},
    );
    expect(await listFolders()).toEqual(['hymns', SOURCE_FOLDER]);
    expect(await edit(restore)).toMatchObject({ok: true});
    expect(await readdir(join(root, RENAMED_FOLDER))).toEqual(['two.llsong']);
    expect(await edit(restore)).toMatchObject({ok: false});
    expect(
      await edit({
        type: 'library.folder.distribute',
        moves: [
          {id: OTHER_ID, folder: null},
          {id: HYMN_ONE_ID, folder: 'missing'},
        ],
      }),
    ).toMatchObject({ok: false});
    expect(await readdir(join(root, RENAMED_FOLDER))).toEqual(['two.llsong']);
    expect(
      await edit({
        type: 'library.folder.distribute',
        moves: [
          {id: OTHER_ID, folder: null},
          {id: HYMN_ONE_ID, folder: RENAMED_FOLDER},
        ],
      }),
    ).toMatchObject({ok: true});
    expect(await readdir(join(root, RENAMED_FOLDER))).toEqual(['one.llsong']);
    expect(
      await edit({...move, folder: null, songs: [HYMN_ONE_ID]}),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.delete',
        folder: RENAMED_FOLDER,
        confirmed: false,
      }),
    ).toMatchObject({ok: true});
    expect(
      await edit({type: 'library.folder.create', name: OTHER_FOLDER}),
    ).toMatchObject({ok: true});
    expect(
      await edit({
        type: 'library.folder.delete',
        folder: OTHER_FOLDER,
        confirmed: false,
      }),
    ).toMatchObject({ok: true});
    expect(await listFolders()).toEqual(['hymns', SOURCE_FOLDER]);
    await store.dispose();
  });
});
