import {mkdir, readFile, writeFile, readdir, rmdir} from 'node:fs/promises';
import {join} from 'node:path';
import {it, expect, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {createMediaId, createMediaPlaylistId} from '@core/schema/common/ids';
import type {FolderCommand} from '@core/schema/media/mediaEdit';
import {MediaStore} from '@main/store/media/mediaStore';
import {MediaFolderSync} from '@main/media/mediaFolderSync';
import {HeldDeletions} from '@main/store/files/heldDeletions';

it('keeps the same media and playlist through moves, folder renames, deletion and undo', async () => {
  const base = await makeTempDir();
  const folder = join(base, 'media');
  const file = join(base, 'media.json');
  const log = recordingLogger();
  await mkdir(join(folder, 'A'), {recursive: true});
  await mkdir(join(folder, 'imported'));
  await writeFile(join(folder, 'A', 'picture.png'), 'other');
  await writeFile(join(folder, 'picture.png'), 'image');
  await writeFile(join(folder, 'video.webm'), 'video');
  const image = createMediaId('00000000-0000-4000-8000-000000000001');
  const video = createMediaId('00000000-0000-4000-8000-000000000002');
  const playlist = {
    id: createMediaPlaylistId('00000000-0000-4000-8000-000000000003'),
    name: 'List',
    items: [image, video],
  };
  const store = new MediaStore({
    file,
    mediaFolder: folder,
    log,
    delayMs: 0,
    held: new HeldDeletions({log, trash: rmdir}),
    files: {
      write: async request => {
        await writeFile(file, request.text);
        return {ok: true, value: undefined};
      },
      remove: async () => ({ok: true, value: undefined}),
    },
    document: {
      name: 'media',
      access: 'editable',
      revision: 1,
      value: {
        format: 'llmedia',
        schemaVersion: 1,
        items: [
          {
            id: image,
            name: 'picture',
            file: 'picture.png',
            kind: 'image',
            size: 5,
          },
          {
            id: video,
            name: 'video',
            file: 'video.webm',
            kind: 'video',
            size: 5,
            props: {end: 'loop'},
          },
        ],
        playlists: [playlist],
        audioPlaylists: [],
      },
    },
  });
  const adopt = vi.fn(async () => undefined);
  const sync = new MediaFolderSync({store, log, adopt});
  const change = async (command: FolderCommand) => {
    const result = await store.apply({
      type: 'media.folder',
      baseRevision: store.get().revision,
      command,
    });
    if (!result.ok || !result.value) throw new Error('Folder change failed');
    return result.value.id;
  };
  try {
    await sync.sync();
    const token = await change({
      kind: 'move',
      ids: [image, video],
      folder: 'A',
    });
    await sync.sync();
    expect(store.get().value.items[0]?.file).toBe('A/picture (2).png');
    expect(await readFile(join(folder, 'A', 'picture.png'), 'utf8')).toBe(
      'other',
    );
    await change({kind: 'rename', folder: 'A', name: 'B'});
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
      items: [
        {id: image, file: 'B/picture (2).png'},
        {id: video, file: 'B/video.webm', props: {end: 'loop'}},
      ],
      playlists: [playlist],
    });
    await change({kind: 'rename', folder: 'B', name: 'A'});
    await change({kind: 'replay', token});
    await sync.sync();
    expect(store.fileOf(image)).toBe(join(folder, 'picture.png'));
    expect(store.fileOf(video)).toBe(join(folder, 'video.webm'));
    expect(store.get().value.playlists).toEqual([playlist]);
    const empty = await change({kind: 'create', parent: 'A'});
    await change({kind: 'delete', folder: empty});
    expect(await readdir(join(folder, 'A'))).toEqual(['picture.png']);
    await change({kind: 'restore', folder: empty});
    expect(store.get().folders).toContain(empty);
    await writeFile(join(folder, empty, '.hidden'), 'hidden');
    await expect(change({kind: 'delete', folder: empty})).rejects.toThrow();
    await expect(
      change({kind: 'delete', folder: 'imported'}),
    ).rejects.toThrow();
    expect(await readFile(join(folder, empty, '.hidden'), 'utf8')).toBe(
      'hidden',
    );
  } finally {
    await sync.dispose();
    await store.dispose();
  }
});
