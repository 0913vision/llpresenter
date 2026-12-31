import {serviceIdSchema, createSongId} from '@core/schema/common/ids';
import {parseService} from '@core/schema/services/service';
import {testId} from '@fixtures/core/schema/testHelpers';
import {slideOf} from '@fixtures/core/slides';
import {join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {
  EVENING_ID,
  HYMN_ONE_ID,
  SUNDAY_ID,
  itemId,
  service,
} from '@fixtures/main/store/testFiles';
import {
  EVENING,
  SONG,
  SUNDAY,
  TEMPLATE,
  TEMPLATE_ID,
  locations,
  serviceFile,
  songFile,
  setUp,
  stored,
} from '@fixtures/main/store/contentStoreFixtures';

describe('ContentStore lists', () => {
  it('keeps the loaded time until a failed save succeeds on retry', async () => {
    const source = {...serviceFile(SUNDAY_ID, []), savedAt: 1000};
    const {store, files, events} = setUp([source]);
    expect(store.serviceList()[0]?.savedAt).toBe(1000);
    files.failAll = true;
    const current = store.service(SUNDAY);
    if (!current) throw new Error('Expected a service');
    await store.apply({
      type: 'service.update',
      baseRevision: current.revision,
      service: current.service,
    });
    await store.flush();
    expect(store.serviceList()[0]?.savedAt).toBe(1000);
    files.failAll = false;
    await store.flush();
    expect(store.serviceList()[0]?.savedAt).toBeGreaterThan(1000);
    expect(events.servicesListChanged).toHaveBeenLastCalledWith(
      store.serviceList(),
    );
  });

  it('publishes the stored hymn and restores the inferred hymn after removal', async () => {
    const {store, events, song} = setUp();
    expect(store.songList()[0]).toMatchObject({
      hymn: {hymnal: 'new', number: 1},
    });
    const hymn = {hymnal: 'new', number: 91} as const;
    const edited = {
      ...song.data,
      titleSlide: slideOf(4, 'songTitle', {hymn}),
    };
    expect(
      await store.apply({type: 'song.update', song: edited, baseRevision: 1}),
    ).toMatchObject({ok: true});
    expect(store.songList()[0]).toMatchObject({
      hymn,
      title: song.data.title,
      slideCount: 4,
    });
    expect(events.songsListChanged).toHaveBeenLastCalledWith(store.songList());
    expect(
      await store.apply({
        type: 'song.update',
        song: song.data,
        baseRevision: 2,
      }),
    ).toMatchObject({ok: true});
    expect(store.songList()[0]).toMatchObject({
      hymn: {hymnal: 'new', number: 1},
    });
    expect(events.songsListChanged).toHaveBeenLastCalledWith(store.songList());
  });

  it('counts the items of each 예배 순서 and 템플릿 without their headers', () => {
    const {store} = setUp([
      serviceFile(SUNDAY, [
        {id: itemId(1), kind: 'header', name: '찬양'},
        {
          id: itemId(2),
          kind: 'song',
          name: '곡',
          song: HYMN_ONE_ID,
          slides: [],
        },
        {id: itemId(3), kind: 'header', name: '찬양'},
        {id: itemId(4), kind: 'header', name: '말씀'},
        {id: itemId(5), kind: 'header', name: '말씀'},
      ]),
    ]);
    expect(store.serviceList()).toMatchObject([{id: SUNDAY, itemCount: 1}]);
    expect(store.templateList()).toMatchObject([
      {id: TEMPLATE_ID, itemCount: 0},
    ]);
  });
});

describe('ContentStore persistence and notifications', () => {
  it('skips undo when a song reached the bin without a link', async () => {
    const {store, files} = setUp();
    vi.spyOn(files, 'remove').mockResolvedValueOnce({
      ok: true,
      value: undefined,
      noUndo: true,
    });
    expect(
      await store.apply({type: 'song.delete', songId: SONG}),
    ).toMatchObject({ok: true, value: {noUndo: true}});
    expect(
      await store.apply({type: 'content.undoDelete', area: 'song', id: SONG}),
    ).toMatchObject({ok: false, error: {reason: 'not-found'}});
  });

  it('restores deleted songs with their original identity and refuses a stale redo', async () => {
    const {store, song} = setUp();
    expect((await store.apply({type: 'song.delete', songId: SONG})).ok).toBe(
      true,
    );
    expect(store.song(SONG)).toBeNull();
    expect(
      (await store.apply({type: 'content.undoDelete', area: 'song', id: SONG}))
        .ok,
    ).toBe(true);
    const restored = store.song(SONG);
    expect(restored?.song).toEqual(song.data);
    expect(restored?.revision).toBeGreaterThan(1);
    if (!restored) throw new Error('Missing restored song');
    await store.apply({
      type: 'song.update',
      song: {...restored.song, title: 'Changed'},
      baseRevision: restored.revision,
    });
    expect(
      await store.apply({type: 'content.redoDelete', area: 'song', id: SONG}),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
    expect(store.song(SONG)?.song.title).toBe('Changed');
  });

  it('brings a deleted document back under its own file name, which holding the deleted file left free', async () => {
    const {store, files} = setUp();
    expect((await store.apply({type: 'song.delete', songId: SONG})).ok).toBe(
      true,
    );
    const [removed] = files.removed;
    expect(
      (await store.apply({type: 'content.undoDelete', area: 'song', id: SONG}))
        .ok,
    ).toBe(true);
    expect(files.written.at(-1)).toBe(removed);
  });

  it('never undoes a different window’s newer deletion', async () => {
    const {store} = setUp();
    const made = await store.apply({type: 'song.create'});
    if (!made.ok) throw new Error('Could not create song');
    const created = store.song(made.value.id);
    if (!created) throw new Error('Missing song');
    await store.apply({type: 'song.delete', songId: SONG});
    await store.apply({type: 'song.delete', songId: created.song.id});
    expect(
      await store.apply({type: 'content.undoDelete', area: 'song', id: SONG}),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
    expect(store.song(SONG)).toBeNull();
    expect(store.song(created.song.id)).toBeNull();
  });

  it('refuses to restore a deleted song when another song took its title', async () => {
    const {store, song} = setUp();
    await store.apply({type: 'song.delete', songId: SONG});
    const created = await store.apply({type: 'song.saveAs', song: song.data});
    expect(created.ok).toBe(true);
    expect(
      await store.apply({type: 'content.undoDelete', area: 'song', id: SONG}),
    ).toMatchObject({ok: false, error: {reason: 'duplicate-title'}});
    expect(store.song(SONG)).toBeNull();
  });

  it('undoes and redoes a service deletion without deleting an open service', async () => {
    const {store} = setUp([serviceFile(SUNDAY_ID, [])]);
    expect(
      (await store.apply({type: 'service.delete', serviceId: SUNDAY})).ok,
    ).toBe(true);
    expect(
      (
        await store.apply({
          type: 'content.undoDelete',
          area: 'service',
          id: SUNDAY,
        })
      ).ok,
    ).toBe(true);
    expect(store.service(SUNDAY)?.service.id).toBe(SUNDAY);
    expect(
      (
        await store.apply({
          type: 'content.redoDelete',
          area: 'service',
          id: SUNDAY,
        })
      ).ok,
    ).toBe(true);
    expect(store.service(SUNDAY)).toBeNull();
  });
  it('serializes a save and deletion while the first write waits', async () => {
    const {store, files} = setUp([
      serviceFile(SUNDAY_ID, [
        {
          id: itemId(1),
          kind: 'song',
          name: '곡',
          song: HYMN_ONE_ID,
          slides: songFile().data.slides,
        },
      ]),
    ]);
    const write = files.write;
    let release = (): void => undefined;
    const gate = new Promise<void>(resolve => {
      release = () => resolve();
    });
    files.write = async request => {
      await gate;
      return write(request);
    };
    const rename = store.apply({
      type: 'song.import',
      draft: {title: '만복의 근원 하나님', slides: songFile().data.slides},
      target: {kind: 'overwrite', songId: SONG, baseRevision: 1},
    });
    const deletion = store.apply({type: 'song.delete', songId: SONG});
    await Promise.resolve();
    expect(files.removed).toEqual([]);
    release();

    const [renamed] = await Promise.all([rename, deletion]);
    expect(renamed).toMatchObject({ok: true});
    await store.flush();

    expect(store.song(SONG)).toBeNull();
    expect(files.written).toHaveLength(1);
    expect(files.removed).toHaveLength(1);
  });

  it('sorts numbered titles using Korean numeric collation', async () => {
    const {store} = setUp();
    const second = await store.apply({type: 'song.create'});
    const tenth = await store.apply({type: 'song.create'});
    for (const [created, title] of [
      [second, '찬송 2'],
      [tenth, '찬송 10'],
    ] as const) {
      if (!created.ok) throw new Error('Could not create a test song');
      const document = store.song(created.value.id);
      if (document === null) throw new Error('Missing test song');
      await store.apply({
        type: 'song.update',
        song: {...document.song, title},
        baseRevision: 1,
      });
    }
    expect(store.songList().map(({title}) => title)).toEqual([
      '만복의 근원 하나님',
      '찬송 2',
      '찬송 10',
    ]);
  });

  it('refuses deletion of the open service without removing its file', async () => {
    const {store, files} = setUp([serviceFile(SUNDAY_ID, [])], {
      openServiceId: SUNDAY,
    });

    expect(
      await store.apply({type: 'service.delete', serviceId: SUNDAY}),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.service(SUNDAY)).not.toBeNull();
    expect(files.removed).toEqual([]);
  });

  it('refuses schema-version changes in whole-document updates', async () => {
    const {store, song} = setUp();

    expect(
      await store.apply({
        type: 'song.update',
        song: {...song.data, schemaVersion: 99},
        baseRevision: 1,
      }),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.song(SONG)?.revision).toBe(1);
  });

  it('clears optional song fields omitted from a whole-document update', async () => {
    const {store, song} = setUp();
    const edited = {...song.data};
    delete edited.updatedAt;

    await store.apply({type: 'song.update', song: edited, baseRevision: 1});

    expect(store.song(SONG)?.song).not.toHaveProperty('updatedAt');
    expect(store.song(SONG)?.song).toHaveProperty('copyright', 'public domain');
  });

  it('makes template updates stale after another template edit', async () => {
    const {store} = setUp();
    const before = store.template(TEMPLATE);
    if (before === null) throw new Error('Missing test template');
    await store.apply({
      type: 'template.update',
      template: {...before.template, name: '새 템플릿'},
      baseRevision: 1,
    });

    expect(
      await store.apply({
        type: 'template.update',
        template: before.template,
        baseRevision: 1,
      }),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
  });
});

describe('ContentStore.openService', () => {
  const sundayFile = join(locations.services, `${SUNDAY_ID}.llservice`);
  const twoServices = () => [
    serviceFile(SUNDAY_ID, []),
    serviceFile(EVENING_ID, []),
  ];

  it('saves and publishes the open service before switching, and moves the delete guard', async () => {
    const {store, files} = setUp(twoServices(), {openServiceId: SUNDAY});
    const publish = vi.fn(() => Promise.resolve());

    expect(await store.openService(EVENING, publish)).toMatchObject({
      ok: true,
      value: {id: EVENING},
    });
    expect(files.written).toEqual([sundayFile]);
    expect(publish).toHaveBeenCalledOnce();
    expect(store.openServiceId).toBe(EVENING);
    expect(
      await store.apply({type: 'service.delete', serviceId: EVENING}),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      (await store.apply({type: 'service.delete', serviceId: SUNDAY})).ok,
    ).toBe(true);
  });

  it('switches away from a read-only service without writing it', async () => {
    const readOnly = stored(
      parseService,
      {...service(SUNDAY_ID, '2026-11-01T11:00', []), schemaVersion: 2},
      sundayFile,
    );
    const {store, files} = setUp([readOnly, serviceFile(EVENING_ID, [])], {
      openServiceId: SUNDAY,
    });

    expect((await store.openService(EVENING, () => Promise.resolve())).ok).toBe(
      true,
    );
    expect(files.written).toEqual([]);
    expect(store.openServiceId).toBe(EVENING);
  });

  it('keeps the open service for an unknown id and when saving it fails', async () => {
    const {store, files} = setUp(twoServices(), {openServiceId: SUNDAY});
    const publish = vi.fn(() => Promise.resolve());
    const missing = testId(
      serviceIdSchema,
      '00000000-0000-4000-8000-000000000003',
    );

    expect(await store.openService(missing, publish)).toMatchObject({
      ok: false,
      error: {reason: 'not-found'},
    });
    expect(files.written).toEqual([]);
    files.failing = new Set([sundayFile]);
    expect((await store.openService(EVENING, publish)).ok).toBe(false);
    expect(store.openServiceId).toBe(SUNDAY);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('Following the library', () => {
  it('rejects a scan started before a local edit', async () => {
    const {store, song} = setUp();
    const revision = store.libraryRevision;
    await store.apply({
      type: 'song.update',
      song: {...song.data, title: 'Edited'},
      baseRevision: 1,
    });
    expect(await store.followLibrary(new Map(), [], {revision})).toBe(false);
    expect(store.song(SONG)?.song.title).toBe('Edited');
  });
  it('adds, reloads and removes songs without saving or changing the service copies', async () => {
    const {store, song, files, events} = setUp();
    const changed = {...song, data: {...song.data, title: 'Outside'}};
    const added = {
      ...song,
      file: join(locations.scores, 'new.llsong'),
      data: {
        ...song.data,
        id: createSongId('00000000-0000-4000-8000-000000000042'),
        score: true as const,
      },
    };
    await store.followLibrary(
      new Map([
        [song.file, changed],
        [added.file, added],
      ]),
      [],
    );
    expect(store.song(SONG)).toMatchObject({
      revision: 2,
      song: {title: 'Outside'},
    });
    expect(store.song(added.data.id)?.song).toEqual(added.data);
    expect(store.songsForService().get(SONG)?.data).toEqual(song.data);
    await store.followLibrary(new Map([[added.file, added]]), []);
    expect(store.song(SONG)).toBeNull();
    expect(store.songsForService().get(SONG)?.data).toEqual(song.data);
    expect(events.songChanged).toHaveBeenLastCalledWith({
      songId: SONG,
      document: null,
      external: true,
    });
    expect(files.written).toEqual([]);
    expect(files.removed).toEqual([]);
  });
  it('ignores invalid replacements and logs a duplicate once, keeping the original path', async () => {
    const {store, song, log, events} = setUp();
    const copy = {...song, file: join(locations.songs, 'copy.llsong')};
    const files = new Map([
      [copy.file, copy],
      [song.file, song],
    ]);
    await store.followLibrary(files, []);
    await store.followLibrary(files, []);
    expect(log.warn).toHaveBeenCalledTimes(1);
    expect(store.storedSongs().get(SONG)?.file).toBe(song.file);
    await store.followLibrary(new Map([[song.file, null]]), []);
    expect(store.song(SONG)?.song).toEqual(song.data);
    expect(events.songChanged).not.toHaveBeenCalled();
  });
  it('keeps a pending edit and reports an outside change once', async () => {
    const {store, song, events} = setUp([], {writeDelayMs: 60000});
    await store.apply({
      type: 'song.update',
      song: {...song.data, title: 'Draft'},
      baseRevision: 1,
    });
    events.songChanged.mockClear();
    await store.followLibrary(new Map([[song.file, song]]), []);
    expect(events.songChanged).not.toHaveBeenCalled();
    await store.followLibrary(new Map(), []);
    await store.followLibrary(new Map(), []);
    expect(store.song(SONG)?.song.title).toBe('Draft');
    expect(events.songChanged).toHaveBeenCalledTimes(1);
    expect(events.songChanged).toHaveBeenCalledWith(
      expect.objectContaining({external: true, conflict: true}),
    );
  });
});
