import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {makeTempDir} from '@fixtures/tempDir';
import {resolve} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {
  createMediaId,
  createMediaPlaylistId,
  createAudioPlaylistId,
} from '@core/schema/common/ids';
import {
  parseMediaDocument,
  type MediaEdit,
  type MediaEditResult,
} from '@core/schema/media/mediaEdit';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import {recordingLogger} from '@fixtures/main/displays/testing';
import type {DocumentFiles} from '@main/store/content/contentPersistence';
import type {DeletionHold} from '@main/store/files/heldDeletions';
import {MediaStore} from '@main/store/media/mediaStore';
import {MEDIA_HISTORY_LIMIT} from '@main/store/media/mediaRevisionHistory';
import {
  editMediaList,
  mediaRefusal,
  type MediaListEdit,
} from '@main/store/media/mediaEdits';

vi.mock('@main/store/media/mediaEdits', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@main/store/media/mediaEdits')>();
  return {...actual, editMediaList: vi.fn(actual.editMediaList)};
});

function uuid(index: number) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}
const VIDEO = createMediaId(uuid(1));
const AUDIO = createMediaId(uuid(2));
const IMAGE = createMediaId(uuid(3));
const NEW = createMediaId(uuid(4));
const LIST = createMediaPlaylistId(uuid(11));
const AUDIO_LIST = createAudioPlaylistId(uuid(12));
const FILE = resolve('/data/settings/media.json');
const FOLDER = resolve('/data/media');

function setup(
  access: 'editable' | 'readOnly' = 'editable',
  held?: DeletionHold,
  inUse?:
    | ((id: string) => boolean)
    | {folder: string; inUse?: (id: string) => boolean},
) {
  vi.useFakeTimers();
  const write = vi
    .fn<DocumentFiles['write']>()
    .mockResolvedValue({ok: true, value: undefined});
  const remove = vi
    .fn<DocumentFiles['remove']>()
    .mockResolvedValue({ok: true, value: undefined});
  const log = recordingLogger();
  const report = vi.fn();
  const store = new MediaStore({
    report,
    file: FILE,
    mediaFolder: typeof inUse === 'object' ? inUse.folder : FOLDER,
    log,
    files: {write, remove},
    held,
    inUse: typeof inUse === 'object' ? inUse.inUse : inUse,
    document: expectSuccess(
      parseMediaDocument({
        name: 'media',
        access,
        revision: 1,
        value: {
          format: 'llmedia',
          schemaVersion: 1,
          future: 'root',
          items: [
            {
              id: VIDEO,
              name: 'Invented video',
              kind: 'video',
              file: 'video.webm',
              size: 20,
              duration: 60,
              future: 'item',
              props: {in: 0, out: 30, end: 'loop', volume: 80, future: 'props'},
            },
            {
              id: AUDIO,
              name: 'Invented audio',
              kind: 'audio',
              file: 'audio.mp3',
              size: 10,
              duration: 100,
            },
            {
              id: IMAGE,
              name: 'Invented image',
              kind: 'image',
              file: 'image.png',
              size: 5,
            },
          ],
          playlists: [
            {
              id: LIST,
              name: 'Visuals',
              items: [VIDEO, IMAGE],
              future: 'playlist',
            },
          ],
          audioPlaylists: [
            {id: AUDIO_LIST, name: 'Audio', items: [AUDIO], loop: false},
          ],
        },
      }),
    ),
  });
  onTestFinished(async () => {
    await store.dispose();
    vi.useRealTimers();
  });
  return {store, write, remove, log, report};
}

async function saved(result: Promise<MediaEditResult>) {
  await vi.advanceTimersByTimeAsync(500);
  return result;
}

async function apply(
  store: MediaStore,
  edit:
    | MediaListEdit
    | Extract<MediaEdit, {type: 'media.undoDelete' | 'media.redoDelete'}>,
) {
  return saved(store.apply(edit));
}

describe('folder scan playlist warnings', () => {
  it('reports both kinds of playlist once, and stays silent on a repeat or return', async () => {
    const {store, report} = setup();
    await saved(store.retire([VIDEO, IMAGE, AUDIO]));
    expect(report).toHaveBeenCalledExactlyOnceWith({
      kind: 'playlist-files-missing',
      revision: 2,
      playlists: [
        {name: 'Visuals', first: 'Invented video', count: 2},
        {name: 'Audio', first: 'Invented audio', count: 1},
      ],
      total: 2,
    });
    await saved(store.retire([VIDEO, IMAGE, AUDIO]));
    const revival = store.revive([VIDEO, IMAGE, AUDIO]);
    if (!revival) throw new Error('Missing retirement records');
    await saved(revival);
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('skips unlisted files and explicit deletions', async () => {
    const {store, report} = setup();
    await saved(
      store.add(
        {
          baseRevision: 1,
          items: [
            {id: NEW, name: 'Loose', kind: 'image', size: 1, file: 'loose.png'},
          ],
        },
        null,
      ),
    );
    await saved(store.retire([NEW]));
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    expect(report).not.toHaveBeenCalled();
  });
});

describe('media list edits and saves', () => {
  it('admits and persists an external absolute media reference', async () => {
    const {store, write} = setup();
    const file = resolve('/external/Original.webm');
    const result = await saved(
      store.add(
        {
          baseRevision: 1,
          items: [{id: NEW, name: 'Original', kind: 'video', file, size: 10}],
        },
        null,
      ),
    );
    expect(result).toMatchObject({ok: true});
    expect(store.fileOf(NEW)).toBe(file);
    expect(store.roots).toContain(resolve('/external'));
    const text: unknown = JSON.parse(write.mock.calls[0]?.[0].text ?? '');
    expect(text).toHaveProperty('items.3.file', file);
    expect(
      (
        await apply(store, {
          type: 'media.properties.update',
          mediaId: NEW,
          baseRevision: 2,
          changes: {name: 'External'},
        })
      ).ok,
    ).toBe(true);
    expect(store.fileOf(NEW)).toBe(file);
    expect(store.get().value.items.at(-1)?.name).toBe('External');
  });

  it('saves a rename before publishing, debounces properties, preserves unknown fields, and rejects stale revisions', async () => {
    const folder = await makeTempDir();
    await writeFile(resolve(folder, 'video.webm'), 'video');
    const {store, write} = setup('editable', undefined, {folder});
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    const first = store.apply({
      type: 'media.properties.update',
      mediaId: VIDEO,
      baseRevision: 1,
      changes: {name: 'Renamed video'},
    });
    await new Promise<void>(resolve => {
      if (store.get().revision === 2) resolve();
      else store.subscribe(() => resolve());
    });
    expect(listener).toHaveBeenCalledOnce();
    expect(store.get().moved).toEqual([VIDEO]);
    expect(write).toHaveBeenCalledOnce();
    write.mockClear();
    await vi.advanceTimersByTimeAsync(400);
    const second = store.apply({
      type: 'media.properties.update',
      mediaId: VIDEO,
      baseRevision: 2,
      changes: {props: {end: 'stop', volume: 40}},
    });
    expect(
      await store.apply({
        type: 'media.properties.update',
        mediaId: VIDEO,
        baseRevision: 1,
        changes: {name: 'Stale'},
      }),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
    await vi.advanceTimersByTimeAsync(499);
    expect(write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toMatchObject({ok: true, value: {revision: 2}});
    expect(await second).toMatchObject({ok: true, value: {revision: 3}});
    expect(store.get().moved).toEqual([]);
    expect(write).toHaveBeenCalledOnce();
    const text: unknown = JSON.parse(write.mock.calls[0]?.[0].text ?? '');
    expect(text).toHaveProperty('future', 'root');
    expect(text).toHaveProperty('items.0.future', 'item');
    expect(text).toHaveProperty('items.0.name', 'Renamed video');
    expect(text).toHaveProperty('items.0.props.future', 'props');
    expect(text).not.toHaveProperty('items.0.props.out');
    expect(store.fileOf(VIDEO)).toBe(resolve(folder, 'Renamed video.webm'));
    expect(await readFile(resolve(folder, 'Renamed video.webm'), 'utf8')).toBe(
      'video',
    );
    stop();
  });

  it('rolls back every moved file when the list write fails', async () => {
    const folder = await makeTempDir();
    const {store, write} = setup('editable', undefined, {folder});
    await writeFile(resolve(folder, 'video.webm'), 'video');
    await writeFile(resolve(folder, 'image.png'), 'image');
    const created = await store.apply({
      type: 'media.folder',
      baseRevision: 1,
      command: {kind: 'create', parent: ''},
    });
    if (!created.ok || !created.value) {
      throw new Error('Folder creation failed');
    }
    const before = store.get();
    write.mockResolvedValueOnce({
      ok: false,
      error: {file: FILE, message: 'Disk full'},
    });
    expect(
      await store.apply({
        type: 'media.folder',
        baseRevision: before.revision,
        command: {kind: 'move', folder: created.value.id, ids: [VIDEO, IMAGE]},
      }),
    ).toMatchObject({ok: false});
    expect(store.get()).toBe(before);
    expect(await readFile(resolve(folder, 'video.webm'), 'utf8')).toBe('video');
    expect(await readFile(resolve(folder, 'image.png'), 'utf8')).toBe('image');
    expect(write).toHaveBeenCalledOnce();
  });

  it.each([
    '',
    'bad?',
    'a/b',
    'a\\b',
    'a:',
    'a.',
    'a ',
    'CON',
    'COM1.txt',
    'lpt²',
    'Image',
    'a\u0001',
    '*',
    '<',
    '>',
    '|',
    '"',
    'x'.repeat(255),
  ])('refuses an invalid or occupied name %s before publishing', async name => {
    const folder = await makeTempDir();
    await writeFile(resolve(folder, 'video.webm'), 'video');
    await writeFile(resolve(folder, 'image.webm'), 'other');
    const {store, write} = setup('editable', undefined, {folder});
    const before = store.get();
    expect(
      await store.apply({
        type: 'media.properties.update',
        mediaId: VIDEO,
        baseRevision: 1,
        changes: {name},
      }),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.get()).toBe(before);
    expect(await readFile(resolve(folder, 'video.webm'), 'utf8')).toBe('video');
    expect(write).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'keeps the list when the source is in use or missing (%s)',
    async inUse => {
      const folder = await makeTempDir();
      if (inUse) await writeFile(resolve(folder, 'video.webm'), 'video');
      const {store} = setup('editable', undefined, {
        folder,
        inUse: () => inUse,
      });
      const before = store.get();
      expect(
        await store.apply({
          type: 'media.properties.update',
          mediaId: VIDEO,
          baseRevision: 1,
          changes: {name: 'New'},
        }),
      ).toMatchObject({ok: false});
      expect(store.get()).toBe(before);
    },
  );

  it('creates, renames, reorders and deletes playlists without deleting library items', async () => {
    const {store, remove} = setup();
    const created = await apply(store, {
      type: 'media.playlist.create',
      kind: 'media',
    });
    if (!created.ok || created.value === null) {
      throw new Error('Playlist not created');
    }
    const playlist = store
      .get()
      .value.playlists.find(item => item.id === created.value?.id);
    if (playlist === undefined) throw new Error('Missing created playlist');
    expect(playlist.name).toBe('새 재생목록');
    expect(
      (
        await apply(store, {
          type: 'media.playlist.update',
          playlist: {
            kind: 'media',
            value: {...playlist, name: 'Ordered', items: [IMAGE, VIDEO]},
          },
          baseRevision: 2,
        })
      ).ok,
    ).toBe(true);
    expect(store.get().value.playlists.at(-1)).toMatchObject({
      name: 'Ordered',
      items: [IMAGE, VIDEO],
    });
    const audio = await apply(store, {
      type: 'media.playlist.create',
      kind: 'audio',
    });
    expect(audio.ok).toBe(true);
    expect(store.get().value.audioPlaylists.at(-1)).toMatchObject({
      name: '새 재생목록',
      loop: false,
      items: [],
    });
    expect(
      (
        await apply(store, {
          type: 'media.playlist.delete',
          playlist: {kind: 'media', id: playlist.id},
        })
      ).ok,
    ).toBe(true);
    expect(store.get().value.items).toHaveLength(3);
    expect(remove).not.toHaveBeenCalled();
  });

  it('returns a refused edit and keeps the list and the file unchanged', async () => {
    const {store, write} = setup();
    const original = store.get();
    const refusal = mediaRefusal('invalid', 'Unknown playlist member');
    vi.mocked(editMediaList).mockReturnValueOnce(refusal);

    expect(await store.apply({type: 'media.delete', mediaId: VIDEO})).toEqual(
      refusal,
    );
    expect(store.get()).toBe(original);
    expect(write).not.toHaveBeenCalled();
  });

  it('removes deleted IDs from all playlists and lookup without deleting media files', async () => {
    const {store, remove} = setup();
    const first = store.apply({type: 'media.delete', mediaId: VIDEO});
    const second = store.apply({type: 'media.delete', mediaId: AUDIO});
    await vi.advanceTimersByTimeAsync(500);
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    expect(store.fileOf(VIDEO)).toBeNull();
    expect(store.fileOf(AUDIO)).toBeNull();
    expect(store.get().value.playlists[0]?.items).toEqual([IMAGE]);
    expect(store.get().value.audioPlaylists[0]?.items).toEqual([]);
    expect(remove).not.toHaveBeenCalled();
  });

  it('undoes and redoes consecutive media deletions including playlist memberships', async () => {
    const {store} = setup();
    const original = store.get().value;
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    await apply(store, {type: 'media.delete', mediaId: AUDIO});
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    expect(store.get().value.items.some(item => item.id === AUDIO)).toBe(true);
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    expect(store.get().value).toEqual(original);
    expect((await apply(store, {type: 'media.redoDelete'})).ok).toBe(true);
    expect(store.get().value.items.some(item => item.id === VIDEO)).toBe(false);
  });

  it('defers only playing media and trashes the other file again on redo', async () => {
    const calls: string[] = [];
    const held: DeletionHold = {
      hold: (file, inPlace) => {
        calls.push(`hold ${file} ${String(inPlace)}`);
        return Promise.resolve(undefined);
      },
      holds: () => false,
      restore: file => {
        calls.push(`restore ${file}`);
        return Promise.resolve();
      },
    };
    const {store} = setup('editable', held, id => id === VIDEO);
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    await apply(store, {type: 'media.delete', mediaId: AUDIO});
    await apply(store, {type: 'media.undoDelete'});
    await apply(store, {type: 'media.redoDelete'});
    const video = resolve(FOLDER, 'video.webm');
    const audio = resolve(FOLDER, 'audio.mp3');
    expect(calls).toEqual([
      `hold ${video} true`,
      `hold ${audio} false`,
      `restore ${audio}`,
      `hold ${audio} false`,
    ]);
  });

  it('publishes the restored item only after its file is available to picture readers', async () => {
    const gate = Promise.withResolvers<undefined>();
    const restore = vi.fn(() => gate.promise);
    const {store} = setup('editable', {
      hold: () => Promise.resolve(undefined),
      holds: () => true,
      restore,
    });
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    const changed = vi.fn();
    store.subscribe(changed);
    const undo = store.apply({type: 'media.undoDelete'});
    await Promise.resolve();
    expect(restore).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();
    expect(store.fileOf(VIDEO)).toBeNull();
    gate.resolve(undefined);
    expect((await saved(undo)).ok).toBe(true);
    expect(changed).toHaveBeenCalledOnce();
    expect(store.fileOf(VIDEO)).toBe(resolve(FOLDER, 'video.webm'));
  });

  it('keeps the record but skips undo after a link failure', async () => {
    const {store} = setup('editable', {
      hold: () => Promise.resolve('no-undo'),
      holds: () => false,
      restore: () => Promise.resolve(),
    });
    expect(
      await apply(store, {type: 'media.delete', mediaId: VIDEO}),
    ).toMatchObject({ok: true, value: {noUndo: true}});
    expect(await apply(store, {type: 'media.undoDelete'})).toMatchObject({
      ok: false,
      error: {reason: 'not-found'},
    });
    expect(store.get().value.removed).toHaveLength(1);
  });

  it('revives a trashed item with the same settings and playlist places', async () => {
    const {store} = setup();
    const before = store.get().value;
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    const revived = store.revive([VIDEO]);
    if (!revived) throw new Error('Expected a deletion record');
    expect((await saved(revived)).ok).toBe(true);
    expect(store.get().value).toEqual(before);
  });

  it('keeps a deleted item as a record with its places, and drops the record when 실행 취소 brings it back', async () => {
    const {store} = setup();
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    const [record] = store.get().value.removed ?? [];
    expect(record?.item).toMatchObject({id: VIDEO, file: 'video.webm'});
    expect(record?.memberships).toMatchObject([
      {kind: 'media', playlistId: LIST},
    ]);
    await apply(store, {type: 'media.undoDelete'});
    expect(store.get().value.removed).toBeUndefined();
    await apply(store, {type: 'media.redoDelete'});
    expect(store.get().value.removed?.map(row => row.item.id)).toEqual([VIDEO]);
  });

  it('retires items whose file left the folder and revives one with its id, settings and playlist place when its file is back', async () => {
    const {store} = setup();
    const original = store.get().value;
    expect((await saved(store.retire([VIDEO, AUDIO]))).ok).toBe(true);
    expect(store.get().value.items.map(item => item.id)).toEqual([IMAGE]);
    expect(store.get().value.playlists[0]?.items).toEqual([IMAGE]);
    expect(store.get().value.removed).toHaveLength(2);
    expect(store.get().value.removed?.[0]).toMatchObject({
      retired: true,
      item: {id: VIDEO, file: 'video.webm'},
    });
    const revived = store.revive([VIDEO]);
    if (revived === null) throw new Error('No record of the video');
    expect((await saved(revived)).ok).toBe(true);
    expect(store.get().value.items.find(item => item.id === VIDEO)).toEqual(
      original.items[0],
    );
    expect(store.get().value.playlists[0]?.items).toEqual([VIDEO, IMAGE]);
    expect(store.get().value.removed?.map(row => row.item.id)).toEqual([AUDIO]);
    expect(store.revive([IMAGE])).toBeNull();
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(false);
  });

  it('brings back several removed items in one change, in the order given, so a folder that came back is one save', async () => {
    const {store} = setup();
    const original = store.get().value;
    expect((await saved(store.retire([VIDEO]))).ok).toBe(true);
    expect((await saved(store.retire([AUDIO]))).ok).toBe(true);
    const revision = store.get().revision;
    const revived = store.revive([AUDIO, VIDEO]);
    if (revived === null) throw new Error('No records');
    expect((await saved(revived)).ok).toBe(true);
    expect(store.get().revision).toBe(revision + 1);
    expect(store.get().value.items.map(item => item.id)).toEqual(
      original.items.map(item => item.id),
    );
    expect(store.get().value.removed ?? []).toEqual([]);
  });

  it('restores a deletion without overwriting a later edit to another media item', async () => {
    const {store} = setup();
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    await apply(store, {
      type: 'media.properties.update',
      mediaId: IMAGE,
      changes: {props: {fit: 'fit'}},
      baseRevision: store.get().revision,
    });
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    expect(
      store.get().value.items.find(item => item.id === IMAGE)?.props?.fit,
    ).toBe('fit');
    expect(store.get().value.items.some(item => item.id === VIDEO)).toBe(true);
    expect(store.get().value.playlists[0]?.items).toContain(VIDEO);
  });

  it('restores a deleted item between repeated playlist occurrences', async () => {
    const {store} = setup();
    const playlist = store.get().value.playlists[0];
    if (!playlist) throw new Error('Missing playlist');
    await apply(store, {
      type: 'media.playlist.update',
      playlist: {
        kind: 'media',
        value: {...playlist, items: [IMAGE, VIDEO, IMAGE]},
      },
      baseRevision: store.get().revision,
    });
    await apply(store, {type: 'media.delete', mediaId: VIDEO});
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    expect(store.get().value.playlists[0]?.items).toEqual([
      IMAGE,
      VIDEO,
      IMAGE,
    ]);
  });

  it('retains at most 100 media deletions', async () => {
    const {store} = setup();
    const items = Array.from({length: 101}, (_, index) => ({
      id: createMediaId(uuid(index + 100)),
      name: `Item ${index}`,
      kind: 'image' as const,
      file: `file-${index}.png`,
      size: 1,
    }));
    expect(
      (
        await saved(
          store.add({baseRevision: store.get().revision, items}, null),
        )
      ).ok,
    ).toBe(true);
    for (const item of items) {
      expect(
        (await apply(store, {type: 'media.delete', mediaId: item.id})).ok,
      ).toBe(true);
    }
    for (let index = 0; index < 100; index++) {
      expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    }
    expect(await apply(store, {type: 'media.undoDelete'})).toMatchObject({
      ok: false,
      error: {reason: 'not-found'},
    });
    expect(store.get().value.items.some(item => item.id === items[0]?.id)).toBe(
      false,
    );
  });

  it('undoes and redoes deleting a playlist with its items', async () => {
    const {store} = setup();
    const playlist = store.get().value.playlists[0];
    if (!playlist) throw new Error('Missing playlist');
    await apply(store, {
      type: 'media.playlist.delete',
      playlist: {kind: 'media', id: playlist.id},
    });
    expect(
      store.get().value.playlists.some(value => value.id === playlist.id),
    ).toBe(false);
    expect((await apply(store, {type: 'media.undoDelete'})).ok).toBe(true);
    expect(
      store.get().value.playlists.find(value => value.id === playlist.id),
    ).toEqual(playlist);
    expect((await apply(store, {type: 'media.redoDelete'})).ok).toBe(true);
    expect(
      store.get().value.playlists.some(value => value.id === playlist.id),
    ).toBe(false);
  });

  it('keeps applied state and returns failed files, then retries the newest content', async () => {
    const {store, write} = setup();
    write.mockResolvedValueOnce({
      ok: false,
      error: {file: FILE, message: 'Disk unavailable'},
    });
    const result = await apply(store, {
      type: 'media.properties.update',
      mediaId: IMAGE,
      baseRevision: 1,
      changes: {props: {fit: 'fit'}},
    });
    expect(result).toEqual({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Disk unavailable',
        applied: {id: IMAGE, revision: 2},
        unchangedFiles: [FILE],
      },
    });
    expect(store.get().revision).toBe(2);
    await store.flush();
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1]?.[0].text).toContain('fit');
  });

  it('refuses read-only edits and closes by flushing accepted edits and dropping subscriptions', async () => {
    const locked = setup('readOnly');
    expect(
      await locked.store.apply({type: 'media.delete', mediaId: VIDEO}),
    ).toMatchObject({ok: false, error: {reason: 'read-only'}});
    expect(locked.write).not.toHaveBeenCalled();
    const {store, write, log} = setup();
    store.subscribe(() => {
      throw new Error('Listener failed');
    });
    const listener = vi.fn();
    store.subscribe(listener);
    const pending = store.apply({
      type: 'media.properties.update',
      mediaId: IMAGE,
      changes: {props: {fit: 'fit'}},
      baseRevision: 1,
    });
    expect(listener).toHaveBeenCalledOnce();
    expect(log.messages('error')).toContain('media change listener failed');
    await store.dispose();
    expect((await pending).ok).toBe(true);
    expect(write).toHaveBeenCalledOnce();
    expect(
      await store.apply({type: 'media.delete', mediaId: IMAGE}),
    ).toMatchObject({ok: false, error: {reason: 'not-found'}});
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('P6a catalog completion port', () => {
  it('adds analysed media into a playlist and replaces its path against the current revision', async () => {
    const {store} = setup();
    const item = {
      id: NEW,
      name: 'Imported invented image',
      kind: 'image',
      file: 'imported.png',
      size: 20,
    } as const;
    expect(
      (
        await saved(
          store.add(
            {baseRevision: 1, items: [item]},
            {kind: 'media', id: LIST},
          ),
        )
      ).ok,
    ).toBe(true);
    expect(store.get().value.playlists[0]?.items).toEqual([VIDEO, IMAGE, NEW]);
    expect(store.fileOf(NEW)).toBe(resolve(FOLDER, 'imported.png'));
    expect(store.get().value.items.find(row => row.id === NEW)?.name).toBe(
      'imported',
    );
    expect(
      (
        await saved(
          store.replace({
            baseRevision: 2,
            items: [{...item, file: 'relinked.png', size: 30}],
          }),
        )
      ).ok,
    ).toBe(true);
    expect(store.fileOf(NEW)).toBe(resolve(FOLDER, 'relinked.png'));
    expect(store.get().value.items.find(row => row.id === NEW)?.name).toBe(
      'relinked',
    );
    expect(await store.replace({baseRevision: 1, items: [item]})).toMatchObject(
      {ok: false, error: {reason: 'stale'}},
    );
    expect(store.get().value).toHaveProperty('playlists.0.future', 'playlist');
  });

  it('rejects invalid analysis, unsafe paths, duplicate IDs and audio-reference kind changes', async () => {
    const {store, write} = setup();
    const invalid = await store.add(
      {
        baseRevision: 1,
        items: [
          {
            id: NEW,
            name: 'Bad metadata',
            kind: 'image',
            file: 'bad.png',
            size: -1,
          },
        ],
      },
      null,
    );
    expect(invalid).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      await store.add(
        {
          baseRevision: 1,
          items: [
            {
              id: NEW,
              name: 'Escape',
              kind: 'image',
              file: '../outside.png',
              size: 1,
            },
          ],
        },
        null,
      ),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    const audio = store.get().value.items.find(item => item.id === AUDIO);
    if (audio === undefined) throw new Error('Missing fixture audio');
    expect(
      await store.replace({
        baseRevision: 1,
        items: [{...audio, kind: 'image'}],
      }),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      await store.add({baseRevision: 1, items: [audio]}, null),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      await store.replace({baseRevision: NaN, items: [audio]}),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(
      await store.add(
        {
          baseRevision: 1,
          items: Array.from(
            {length: MEDIA_LIMITS.importBatch + 1},
            () => audio,
          ),
        },
        null,
      ),
    ).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(store.get().revision).toBe(1);
    expect(write).not.toHaveBeenCalled();
  });

  describe('adding imported media', () => {
    const video = {
      id: NEW,
      name: 'Imported video',
      kind: 'video',
      file: 'imported.webm',
      size: 1,
    } as const;

    it.each([0, 1.5, NaN])(
      'refuses the list revision %s without changing the list',
      async baseRevision => {
        const {store, write} = setup();
        expect(
          await store.add({baseRevision, items: [video]}, null),
        ).toMatchObject({ok: false, error: {reason: 'invalid'}});
        expect(store.get().revision).toBe(1);
        expect(write).not.toHaveBeenCalled();
      },
    );

    it('refuses an import into a read-only list', async () => {
      const {store, write} = setup('readOnly');
      expect(
        await store.add({baseRevision: 1, items: [video]}, null),
      ).toMatchObject({ok: false, error: {reason: 'read-only'}});
      expect(write).not.toHaveBeenCalled();
    });

    it('refuses a destination playlist that no longer exists and keeps the list', async () => {
      const {store, write} = setup();
      expect(
        await store.add(
          {baseRevision: 1, items: [video]},
          {kind: 'media', id: createMediaPlaylistId(uuid(77))},
        ),
      ).toMatchObject({ok: false, error: {reason: 'not-found'}});
      expect(store.get().value.items).toHaveLength(3);
      expect(write).not.toHaveBeenCalled();
    });

    it('refuses a video for an audio destination playlist and keeps the list', async () => {
      const {store, write} = setup();
      expect(
        await store.add(
          {baseRevision: 1, items: [video]},
          {kind: 'audio', id: AUDIO_LIST},
        ),
      ).toMatchObject({ok: false, error: {reason: 'invalid'}});
      expect(store.get().value.items).toHaveLength(3);
      expect(write).not.toHaveBeenCalled();
    });
  });
});

describe('media edits across revisions', () => {
  const properties = {
    type: 'media.properties.update',
    mediaId: VIDEO,
    changes: {props: {volume: 50}},
  } as const;
  const playlist = {
    type: 'media.playlist.update',
    playlist: {
      kind: 'media',
      value: {id: LIST, name: 'Edited', items: [IMAGE]},
    },
  } as const;
  const create = {
    type: 'media.folder',
    command: {kind: 'create', parent: 'Parent'},
  } as const;

  async function scan(store: MediaStore, folders: string[]) {
    for (const path of folders) {
      await mkdir(resolve(store.folder, path), {recursive: true});
    }
    expect(
      await saved(
        store.reconcileFolder({folders}, new Map(), store.get().revision),
      ),
    ).toMatchObject({ok: true});
  }

  async function withParent() {
    const folder = await makeTempDir();
    const {store} = setup('editable', undefined, {folder});
    await scan(store, ['Parent']);
    return store;
  }

  it.each([properties, playlist, create])(
    'accepts $type after an unrelated import',
    async edit => {
      const store = await withParent();
      const baseRevision = store.get().revision;
      await saved(
        store.add(
          {
            baseRevision,
            items: [
              {id: NEW, name: 'New', kind: 'image', file: 'New.png', size: 1},
            ],
          },
          null,
        ),
      );
      expect(await saved(store.apply({...edit, baseRevision}))).toMatchObject({
        ok: true,
        value: {revision: baseRevision + 2},
      });
    },
  );

  it.each([properties, playlist, create])(
    'refuses $type beyond the retained revisions',
    async edit => {
      const store = await withParent();
      const baseRevision = store.get().revision;
      for (let index = 0; index <= MEDIA_HISTORY_LIMIT; index++) {
        await scan(store, ['Parent', String(index)]);
      }
      expect(await saved(store.apply({...edit, baseRevision}))).toMatchObject({
        ok: false,
        error: {reason: 'stale'},
      });
      expect(
        await saved(store.apply({...edit, baseRevision: baseRevision + 1})),
      ).toMatchObject({ok: true});
    },
  );

  it.each([
    {edit: properties, change: {...properties, changes: {props: {volume: 20}}}},
    {edit: properties, change: {type: 'media.delete', mediaId: VIDEO} as const},
    {edit: playlist, change: playlist},
    {
      edit: playlist,
      change: {
        type: 'media.playlist.delete',
        playlist: {kind: 'media', id: LIST},
      } as const,
    },
  ])(
    'refuses $edit.type after $change.type on its target',
    async ({edit, change}) => {
      const {store} = setup();
      const baseRevision = store.get().revision;
      const first = {...change, baseRevision};
      expect(await apply(store, first)).toMatchObject({
        ok: true,
      });
      expect(await apply(store, {...edit, baseRevision})).toMatchObject({
        ok: false,
        error: {reason: 'stale'},
      });
    },
  );

  it.each([{folders: ['Renamed']}, {folders: []}])(
    'refuses creation after the parent is renamed or removed',
    async ({folders}) => {
      const store = await withParent();
      const baseRevision = store.get().revision;
      await scan(store, folders);
      expect(await store.apply({...create, baseRevision})).toMatchObject({
        ok: false,
        error: {reason: 'stale'},
      });
    },
  );

  it('tracks descendants without matching similarly named folders', async () => {
    const store = await withParent();
    const baseRevision = store.get().revision;
    await scan(store, ['Parent', 'ParentOther']);
    expect(await store.apply({...create, baseRevision})).toMatchObject({
      ok: true,
    });
    const current = store.get().revision;
    await scan(store, [...(store.get().folders ?? []), 'Parent/Child']);
    expect(await store.apply({...create, baseRevision: current})).toMatchObject(
      {
        ok: false,
        error: {reason: 'stale'},
      },
    );
    expect(
      await store.apply({
        type: 'media.folder',
        baseRevision: current,
        command: {kind: 'rename', folder: 'Parent', name: 'New'},
      }),
    ).toMatchObject({ok: false, error: {reason: 'stale'}});
  });

  it('remembers a referenced item even after undo restores it', async () => {
    const {store} = setup();
    const baseRevision = store.get().revision;
    await apply(store, {type: 'media.delete', mediaId: IMAGE});
    await apply(store, {type: 'media.undoDelete'});
    expect(await apply(store, {...playlist, baseRevision})).toMatchObject({
      ok: false,
      error: {reason: 'stale'},
    });
  });

  it('protects the destination playlist from a delayed replacement', async () => {
    const {store} = setup();
    const baseRevision = store.get().revision;
    await saved(
      store.add(
        {
          baseRevision,
          items: [
            {id: NEW, name: 'New', kind: 'image', file: 'New.png', size: 1},
          ],
        },
        {kind: 'media', id: LIST},
      ),
    );
    expect(await apply(store, {...playlist, baseRevision})).toMatchObject({
      ok: false,
      error: {reason: 'stale'},
    });
  });
});
