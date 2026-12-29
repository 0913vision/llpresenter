import {
  mediaRenameHistory,
  playlistRenameHistory,
} from '@renderer/platform/undo/renameHistory';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import type {MediaId} from '@core/schema/common/ids';
import type {Notice} from '@renderer/ui/popups/notices';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import type {MediaImportRequest} from '@core/schema/media/mediaEdit';
import {
  audioPlaylistId,
  mediaDocument,
  mediaFixture,
  mediaId,
  mediaItem,
  playlistId,
} from '@fixtures/renderer/features/media/mediaTesting';
import {MediaLibrary} from '@renderer/features/media/mediaLibrary';
import {chosenPlaylist} from '@renderer/features/media/mediaEntries';

function setup(fixture = mediaFixture(mediaDocument([mediaItem(1)]))) {
  const library = new MediaLibrary(fixture.api);
  const problems = vi.fn<(notice: Notice) => void>();
  const stop = library.start(problems);
  onTestFinished(stop);
  return {...fixture, library, problems, stop};
}

const JOB = {mediaId: mediaId(9), fileName: 'Invented.mp4'} as const;

describe('media library for the media view', () => {
  describe('media item names in 진행', () => {
    const item = mediaItem(1, {internal: true, name: 'Old'});

    async function setupRename() {
      undoTimeline.showTab('show');
      onTestFinished(() => {
        mediaRenameHistory.forget();
        undoTimeline.showTab('prep');
      });
      const fixture = setup(mediaFixture(mediaDocument([item])));
      await vi.waitFor(() =>
        expect(fixture.library.getSnapshot().document).not.toBeNull(),
      );
      fixture.edit.mockResolvedValue({
        ok: true,
        value: {id: item.id, revision: 2},
      });
      return fixture;
    }

    it('undoes and redoes one rename against the current document', async () => {
      const {library, edit, pushDocument} = await setupRename();
      expect(await library.rename(item.id, ' New ')).toBe(true);
      pushDocument(mediaDocument([{...item, name: 'New'}], 2));
      const report = vi.fn();
      expect(await undoTimeline.replay('undo', report)).toBe(true);
      expect(await undoTimeline.replay('undo', report)).toBe(false);
      pushDocument(mediaDocument([item], 3));
      expect(await undoTimeline.replay('redo', report)).toBe(true);
      expect(edit.mock.calls.map(([change]) => change)).toEqual(
        ['New', 'Old', 'New'].map((name, index) => ({
          type: 'media.properties.update',
          mediaId: item.id,
          changes: {name},
          baseRevision: index + 1,
        })),
      );
      expect(report).not.toHaveBeenCalled();
    });

    it('skips unchanged and refused names', async () => {
      const {library, edit, problems} = await setupRename();
      expect(await library.rename(item.id, ' Old ')).toBe(true);
      expect(edit).not.toHaveBeenCalled();
      edit.mockResolvedValueOnce({
        ok: false,
        error: {reason: 'stale', message: 'Refused'},
      });
      expect(await library.rename(item.id, 'New')).toBe(false);
      expect(problems).toHaveBeenCalledTimes(1);
      expect(await undoTimeline.replay('undo', vi.fn())).toBe(false);
    });

    it('reports a missing item through undo without writing', async () => {
      const {library, edit, pushDocument} = await setupRename();
      await library.rename(item.id, 'New');
      pushDocument(mediaDocument([], 2));
      const report = vi.fn();
      expect(await undoTimeline.replay('undo', report)).toBe(false);
      expect(report).toHaveBeenCalledTimes(1);
      expect(edit).toHaveBeenCalledTimes(1);
    });
  });

  it('reports initial readiness after the media document and auxiliary reads answer', async () => {
    const document = mediaDocument([mediaItem(1)]);
    const fixture = mediaFixture(document);
    let answer: (value: typeof document) => void = () => undefined;
    vi.spyOn(fixture.api.media, 'get').mockImplementationOnce(
      () =>
        new Promise(resolve => {
          answer = resolve;
        }),
    );
    const ready = vi.fn();
    const stop = new MediaLibrary(fixture.api).start(vi.fn(), ready);
    await Promise.resolve();
    expect(ready).not.toHaveBeenCalled();
    answer(document);
    await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
    stop();
  });
  it('retries a published playlist name until its applied revision is persisted', async () => {
    const list = (name: string, revision: number) =>
      mediaDocument([], revision, {
        playlists: [{id: playlistId(1), name, items: []}],
      });
    const {library, edit, pushDocument} = setup(mediaFixture(list('Old', 1)));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document).not.toBeNull(),
    );
    const playlist = {
      kind: 'media' as const,
      id: playlistId(1),
      name: 'Old',
      items: [],
    };
    edit.mockResolvedValueOnce({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: playlist.id, revision: 2},
        unchangedFiles: ['media.json'],
      },
    });
    expect(await library.renamePlaylist(playlist, 'New')).toBe(false);
    pushDocument(list('New', 2));
    edit.mockResolvedValueOnce({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: playlist.id, revision: 3},
        unchangedFiles: ['media.json'],
      },
    });
    expect(await library.renamePlaylist(playlist, 'New')).toBe(false);
    pushDocument(list('New', 3));
    edit.mockResolvedValueOnce({
      ok: true,
      value: {id: playlist.id, revision: 4},
    });
    expect(await library.renamePlaylist(playlist, 'New')).toBe(true);
    expect(edit).toHaveBeenCalledTimes(3);
    expect(edit).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({baseRevision: 2}),
    );
    expect(edit).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({baseRevision: 3}),
    );
    expect(await library.renamePlaylist(playlist, 'New')).toBe(true);
    expect(edit).toHaveBeenCalledTimes(3);
  });
  it('replays a playlist rename in 진행 without sending a live command', async () => {
    undoTimeline.showTab('show');
    onTestFinished(() => {
      playlistRenameHistory.forget();
      undoTimeline.showTab('prep');
    });
    const list = (name: string, revision: number) =>
      mediaDocument([], revision, {
        playlists: [{id: playlistId(1), name, items: []}],
      });
    const {library, edit, pushDocument, send} = setup(
      mediaFixture(list('Old', 1)),
    );
    await vi.waitFor(() =>
      expect(library.getSnapshot().document).not.toBeNull(),
    );
    const playlist = {
      kind: 'media' as const,
      id: playlistId(1),
      name: 'Old',
      items: [],
    };
    edit.mockResolvedValue({ok: true, value: {id: playlist.id, revision: 2}});
    expect(await library.renamePlaylist(playlist, 'New')).toBe(true);
    pushDocument(list('New', 2));
    const lastName = (): string | undefined => {
      const change = edit.mock.lastCall?.[0];
      return change?.type === 'media.playlist.update'
        ? change.playlist.value.name
        : undefined;
    };
    await undoTimeline.replay('undo', () => undefined);
    expect(lastName()).toBe('Old');
    pushDocument(list('Old', 3));
    await undoTimeline.replay('redo', () => undefined);
    expect(lastName()).toBe('New');
    expect(send).not.toHaveBeenCalled();
  });

  it('reports a trashed file without offering undo when linking fails', async () => {
    const item = mediaItem(1);
    const {library, edit, problems} = setup();
    edit.mockResolvedValueOnce({
      ok: true,
      value: {id: item.id, revision: 2, noUndo: true},
    });
    expect(await library.deleteMedia(item.id, item.name)).toBe(true);
    expect(problems).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '파일을 휴지통으로 이동했습니다.',
        meta: [item.name],
      }),
    );
    expect(problems.mock.calls[0]?.[0].actions).toBeUndefined();
  });

  it.each(['media', 'playlist'] as const)(
    'restores a deleted %s to its list in 진행 and removes it again',
    async kind => {
      undoTimeline.showTab('show');
      onTestFinished(() => undoTimeline.showTab('prep'));
      const item = mediaItem(1);
      const playlist = {id: playlistId(1), name: 'Mixed', items: [item.id]};
      const list = (revision: number, deleted: boolean) =>
        mediaDocument(deleted && kind === 'media' ? [] : [item], revision, {
          playlists:
            deleted && kind === 'playlist'
              ? []
              : [{...playlist, items: deleted ? [] : [item.id]}],
        });
      const {library, edit, pushDocument, send} = setup(
        mediaFixture(list(1, false)),
      );
      await vi.waitFor(() =>
        expect(library.getSnapshot().document).toEqual(list(1, false)),
      );
      const id = kind === 'media' ? item.id : playlist.id;
      edit.mockImplementation(change => {
        const restored = change.type === 'media.undoDelete';
        const revision = (library.getSnapshot().document?.revision ?? 0) + 1;
        pushDocument(list(revision, !restored));
        return Promise.resolve({ok: true, value: {id, revision}});
      });

      const removed =
        kind === 'media'
          ? await library.deleteMedia(item.id, item.name)
          : await library.deletePlaylist({...playlist, kind: 'media'});
      expect(removed).toBe(true);
      expect(library.getSnapshot().document).toEqual(list(2, true));
      expect(await undoTimeline.replay('undo', vi.fn())).toBe(true);
      expect(library.getSnapshot().document).toEqual(list(3, false));
      expect(await undoTimeline.replay('redo', vi.fn())).toBe(true);
      expect(library.getSnapshot().document).toEqual(list(4, true));
      expect(send).not.toHaveBeenCalled();
    },
  );
  it.each(['media', 'audio'] as const)(
    'imports dropped files into a %s playlist with its copy progress',
    async kind => {
      const {library, importFiles, pathForFile} = setup();
      const file = new File(['Invented bytes'], 'dropped.mp3');
      pathForFile.mockReturnValue('C:\\media\\dropped.mp3');
      importFiles.mockResolvedValue({
        ok: true,
        value: [{...JOB, phase: 'queued', percent: 0}],
      });
      const playlist: MediaImportRequest['playlist'] =
        kind === 'media'
          ? {kind, id: playlistId(1)}
          : {kind, id: audioPlaylistId(1)};
      await library.importFiles([file], playlist);
      expect(pathForFile).toHaveBeenCalledExactlyOnceWith(file);
      expect(importFiles).toHaveBeenCalledExactlyOnceWith({
        source: {kind: 'files', paths: ['C:\\media\\dropped.mp3']},
        playlist,
      });
      expect(library.getSnapshot().jobs).toHaveLength(1);
      expect(library.getSnapshot().destinations.get(JOB.mediaId)).toBe(
        playlist.id,
      );
    },
  );

  it('skips unbacked files and reports a drop without any native paths', async () => {
    const {library, importFiles, pathForFile, problems} = setup();
    const file = new File(['Invented bytes'], 'clip.mp4');
    await library.importFiles([file], null);
    expect(importFiles).not.toHaveBeenCalled();
    expect(problems).toHaveBeenCalledWith(
      expect.objectContaining({title: '미디어를 가져올 수 없습니다.'}),
    );
    pathForFile
      .mockReturnValueOnce('')
      .mockReturnValueOnce('C:\\media\\clip.mp4');
    await library.importFiles([file, file], null);
    expect(importFiles).toHaveBeenCalledExactlyOnceWith({
      source: {kind: 'files', paths: ['C:\\media\\clip.mp4']},
      playlist: null,
    });
  });

  it('caps native path reads and the import batch before sending a large drop', async () => {
    const {library, importFiles, pathForFile} = setup();
    pathForFile.mockImplementation(file => `C:\\media\\${file.name}`);
    const files = Array.from(
      {length: MEDIA_LIMITS.importBatch + 5},
      (_, index) => new File(['Invented bytes'], `${index}.mp4`),
    );
    await library.importFiles(files, null);
    expect(pathForFile).toHaveBeenCalledTimes(MEDIA_LIMITS.importBatch);
    const request = importFiles.mock.calls[0]?.[0];
    expect(request?.source.kind).toBe('files');
    if (request?.source.kind !== 'files') {
      throw new Error('Expected file import');
    }
    expect(request.source.paths).toHaveLength(MEDIA_LIMITS.importBatch);
    expect(request.source.paths.at(-1)).toBe(
      `C:\\media\\${MEDIA_LIMITS.importBatch - 1}.mp4`,
    );
  });
  it.each(['media', 'audio'] as const)(
    'removes from the current %s playlist after a newer document push',
    async kind => {
      const list = (items: readonly MediaId[], revision: number) =>
        mediaDocument(
          [mediaItem(1), mediaItem(2), mediaItem(3)],
          revision,
          kind === 'media'
            ? {playlists: [{id: playlistId(1), name: 'Current', items}]}
            : {
                audioPlaylists: [
                  {id: audioPlaylistId(1), name: 'Current', items, loop: true},
                ],
              },
        );
      const initial = list([mediaId(1), mediaId(2)], 1);
      const playlist = chosenPlaylist(initial, {
        kind,
        id: kind === 'media' ? playlistId(1) : audioPlaylistId(1),
      });
      if (playlist === null) throw new Error('Missing playlist');
      const {library, edit, pushDocument} = setup(mediaFixture(initial));
      await vi.waitFor(() =>
        expect(library.getSnapshot().document?.revision).toBe(1),
      );
      const latest = list([mediaId(1), mediaId(2), mediaId(3)], 7);
      pushDocument(latest);
      await library.removeFromPlaylist(playlist, mediaId(1), 'Invented 1');
      const current =
        kind === 'media'
          ? latest.value.playlists[0]
          : latest.value.audioPlaylists[0];
      expect(edit).toHaveBeenCalledExactlyOnceWith({
        type: 'media.playlist.update',
        baseRevision: 7,
        playlist: {kind, value: {...current, items: [mediaId(2), mediaId(3)]}},
      });
      edit.mockClear();
      pushDocument(list([mediaId(2), mediaId(3)], 8));
      await library.removeFromPlaylist(playlist, mediaId(1), 'Already gone');
      expect(edit).not.toHaveBeenCalled();
      await library.removeFromPlaylist(
        playlist,
        mediaId(3),
        'Added since menu opened',
      );
      expect(edit).toHaveBeenCalledExactlyOnceWith({
        type: 'media.playlist.update',
        baseRevision: 8,
        playlist: {kind, value: {...current, items: [mediaId(2)]}},
      });
      edit.mockClear();
      pushDocument(mediaDocument([], 9));
      await library.removeFromPlaylist(
        playlist,
        mediaId(2),
        'Playlist deleted',
      );
      expect(edit).not.toHaveBeenCalled();
    },
  );

  it('compares a rename against the current playlist name and preserves new items', async () => {
    const initial = mediaDocument([], 1, {
      playlists: [{id: playlistId(1), name: 'Old', items: [mediaId(1)]}],
    });
    const playlist = chosenPlaylist(initial, {
      kind: 'media',
      id: playlistId(1),
    });
    if (playlist === null) throw new Error('Missing playlist');
    const {library, edit, pushDocument} = setup(mediaFixture(initial));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(1),
    );
    pushDocument(
      mediaDocument([], 2, {
        playlists: [
          {id: playlistId(1), name: 'New', items: [mediaId(1), mediaId(2)]},
        ],
      }),
    );
    await library.renamePlaylist(playlist, 'New');
    expect(edit).not.toHaveBeenCalled();
    await library.renamePlaylist(playlist, 'Old');
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'media.playlist.update',
      baseRevision: 2,
      playlist: {
        kind: 'media',
        value: {
          id: playlistId(1),
          name: 'Old',
          items: [mediaId(1), mediaId(2)],
        },
      },
    });
  });
  it('reads the list and the missing files, and follows only newer lists', async () => {
    const {library, pushDocument, pushMissing} = setup();
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(1),
    );
    pushDocument(mediaDocument([mediaItem(1), mediaItem(2)], 3));
    pushDocument(mediaDocument([], 2));
    expect(library.getSnapshot().document?.value.items).toHaveLength(2);
    pushMissing([mediaId(2)]);
    expect(library.getSnapshot().missing).toEqual(new Set([mediaId(2)]));
  });

  it('keeps imports in progress until they end, and reports a failed one', () => {
    const {library, problems, pushProgress} = setup();
    pushProgress({...JOB, phase: 'copying', percent: 40});
    expect(library.getSnapshot().jobs).toEqual([
      {...JOB, phase: 'copying', percent: 40},
    ]);
    pushProgress({
      ...JOB,
      phase: 'failed',
      percent: 100,
      message: '재생할 수 없는 형식',
    });
    expect(library.getSnapshot().jobs).toEqual([]);
    expect(problems).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '미디어를 가져올 수 없습니다.',
        meta: ['Invented.mp4', '재생할 수 없는 형식'],
      }),
    );
  });

  it('imports through the dialog into a playlist and shows the queued files', async () => {
    const {library, importFiles} = setup();
    importFiles.mockResolvedValue({
      ok: true,
      value: [{...JOB, phase: 'queued', percent: 0}],
    });
    await library.import(null);
    expect(importFiles).toHaveBeenCalledWith({
      source: {kind: 'dialog'},
      playlist: null,
    });
    expect(library.getSnapshot().jobs).toEqual([
      {...JOB, phase: 'queued', percent: 0},
    ]);
  });

  it('reports a refused import, cancel, or relink in Korean and logs the reason', async () => {
    const {library, importFiles, edit, problems, write} = setup();
    const refusal = {
      ok: false,
      error: {reason: 'invalid', message: 'Invented refusal'},
    } as const;
    importFiles.mockResolvedValue(refusal);
    edit.mockResolvedValue(refusal);
    await library.import(null);
    await library.cancel(mediaId(9), 'Invented.mp4');
    await library.relink(mediaId(1), 'Invented 1');
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '미디어를 가져올 수 없습니다.',
      '복사를 멈출 수 없습니다.',
      '미디어 파일을 다시 연결할 수 없습니다.',
    ]);
    expect(write).toHaveBeenCalledTimes(3);
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({detail: 'Invented refusal'}),
    );
  });

  it('stays quiet for a copy that already ended and a relink saved later', async () => {
    const {library, edit, problems} = setup();
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'not-found', message: 'This import already ended'},
    });
    await library.cancel(mediaId(9), 'Invented.mp4');
    edit.mockResolvedValueOnce({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented full disk',
        applied: {id: mediaId(1), revision: 2},
        unchangedFiles: ['media.json'],
      },
    });
    await library.relink(mediaId(1), 'Invented 1');
    expect(edit).toHaveBeenCalledWith({
      type: 'media.relink',
      mediaId: mediaId(1),
    });
    expect(problems).not.toHaveBeenCalled();
  });

  it('reports a list that cannot load and stops following on stop', async () => {
    const fixture = mediaFixture();
    const library = new MediaLibrary({
      ...fixture.api,
      media: {
        ...fixture.api.media,
        get: () => Promise.reject(new Error('Invented failure')),
      },
    });
    const problems = vi.fn<(notice: Notice) => void>();
    const stop = library.start(problems);
    await vi.waitFor(() =>
      expect(problems).toHaveBeenCalledWith(
        expect.objectContaining({title: '미디어를 불러올 수 없습니다.'}),
      ),
    );
    stop();
    expect(fixture.listeners.document.size).toBe(0);
    expect(fixture.listeners.imports.size).toBe(0);
    expect(fixture.listeners.missing.size).toBe(0);
  });

  it('still reports a rename that fails after the view has stopped', async () => {
    const list = mediaDocument([], 1, {
      playlists: [{id: playlistId(1), name: 'Old', items: []}],
    });
    const {library, edit, problems, stop} = setup(mediaFixture(list));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document).not.toBeNull(),
    );
    let finish: (reply: Awaited<ReturnType<typeof edit>>) => void = () =>
      undefined;
    edit.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const renaming = library.renamePlaylist(
      {kind: 'media', id: playlistId(1), name: 'Old', items: []},
      'New',
    );

    stop();
    finish({ok: false, error: {reason: 'invalid', message: 'Invented'}});

    expect(await renaming).toBe(false);
    expect(problems).toHaveBeenCalledWith(
      expect.objectContaining({key: 'media-view:playlist-name'}),
    );
  });

  it('keeps a missing-files push over a first reply that arrives later', async () => {
    const fixture = mediaFixture();
    let reply: (missing: readonly MediaId[]) => void = () => undefined;
    fixture.missing.mockReturnValue(
      new Promise(resolve => {
        reply = resolve;
      }),
    );
    const {library, pushMissing} = setup(fixture);
    pushMissing([mediaId(2)]);
    reply([]);
    await Promise.resolve();
    expect(library.getSnapshot().missing).toEqual(new Set([mediaId(2)]));
  });

  it('takes the first reply, then follows the pushes after it', async () => {
    const fixture = mediaFixture();
    fixture.missing.mockResolvedValue([mediaId(1)]);
    const {library, pushMissing} = setup(fixture);
    await vi.waitFor(() =>
      expect(library.getSnapshot().missing).toEqual(new Set([mediaId(1)])),
    );
    pushMissing([mediaId(2)]);
    expect(library.getSnapshot().missing).toEqual(new Set([mediaId(2)]));
  });

  it('reports a rejected import, cancel, or relink, and relinks again after one', async () => {
    const {library, importFiles, edit, problems, write} = setup();
    importFiles.mockRejectedValue(new Error('Invented IPC failure'));
    edit.mockRejectedValue(new Error('Invented malformed reply'));
    await library.import(null);
    await library.cancel(mediaId(9), 'Invented.mp4');
    await library.relink(mediaId(1), 'Invented 1');
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '미디어를 가져올 수 없습니다.',
      '복사를 멈출 수 없습니다.',
      '미디어 파일을 다시 연결할 수 없습니다.',
    ]);
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({detail: 'Invented malformed reply'}),
    );
    edit.mockResolvedValue({ok: true, value: null});
    await library.relink(mediaId(1), 'Invented 1');
    expect(edit).toHaveBeenLastCalledWith({
      type: 'media.relink',
      mediaId: mediaId(1),
    });
    expect(problems).toHaveBeenCalledTimes(3);
  });

  it('remembers the playlist each import joins until it ends', async () => {
    const {library, importFiles, pushProgress} = setup();
    importFiles.mockResolvedValue({
      ok: true,
      value: [
        {...JOB, phase: 'queued', percent: 0},
        {
          mediaId: mediaId(10),
          fileName: 'Odd.txt',
          phase: 'failed',
          percent: 0,
          message: '지원하지 않는 형식',
        },
      ],
    });
    await library.import({kind: 'media', id: playlistId(1)});
    expect(library.getSnapshot().destinations).toEqual(
      new Map([[JOB.mediaId, playlistId(1)]]),
    );
    pushProgress({...JOB, phase: 'complete', percent: 100});
    expect(library.getSnapshot().destinations.size).toBe(0);
  });

  it('creates a playlist and answers its id, also when its save failed', async () => {
    const {library, edit, problems} = setup();
    edit.mockResolvedValueOnce({
      ok: true,
      value: {id: playlistId(1), revision: 2},
    });
    expect(await library.createPlaylist('media')).toBe(playlistId(1));
    edit.mockResolvedValueOnce({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented full disk',
        applied: {id: audioPlaylistId(1), revision: 3},
        unchangedFiles: ['media.json'],
      },
    });
    expect(await library.createPlaylist('audio')).toBe(audioPlaylistId(1));
    edit.mockRejectedValueOnce(new Error('Invented failure'));
    expect(await library.createPlaylist('media')).toBeNull();
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '재생목록을 만들 수 없습니다.',
    ]);
  });

  it('renames a playlist at the list revision, and skips a blank or unchanged name', async () => {
    const lists = mediaDocument([mediaItem(1)], 4, {
      playlists: [{id: playlistId(1), name: 'Old', items: [mediaId(1)]}],
    });
    const {library, edit, problems} = setup(mediaFixture(lists));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(4),
    );
    const playlist = {
      kind: 'media',
      id: playlistId(1),
      name: 'Old',
      items: [mediaId(1)],
    } as const;
    await library.renamePlaylist(playlist, '  ');
    await library.renamePlaylist(playlist, 'Old');
    expect(edit).not.toHaveBeenCalled();
    await library.renamePlaylist(playlist, ' New ');
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'media.playlist.update',
      playlist: {
        kind: 'media',
        value: {id: playlistId(1), name: 'New', items: [mediaId(1)]},
      },
      baseRevision: 4,
    });
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'Invented newer list'},
    });
    expect(await library.renamePlaylist(playlist, 'Newer')).toBe(false);
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '재생목록 이름을 바꿀 수 없습니다.',
    ]);
    edit.mockResolvedValueOnce({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented disk failure',
        applied: {id: playlist.id, revision: 5},
        unchangedFiles: ['media.json'],
      },
    });
    expect(await library.renamePlaylist(playlist, 'Unsaved')).toBe(false);
  });

  it('deletes a playlist and answers whether it went', async () => {
    const {library, edit, problems} = setup();
    const playlist = {
      kind: 'audio',
      id: audioPlaylistId(1),
      name: 'Hymns',
      items: [],
    } as const;
    expect(await library.deletePlaylist(playlist)).toBe(true);
    expect(edit).toHaveBeenCalledWith({
      type: 'media.playlist.delete',
      playlist: {kind: 'audio', id: audioPlaylistId(1)},
    });
    edit.mockRejectedValueOnce(new Error('Invented failure'));
    expect(await library.deletePlaylist(playlist)).toBe(false);
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '재생목록을 삭제할 수 없습니다.',
    ]);
  });

  it('says why an undone media delete was refused and forgets the steps, so no later 실행 취소 or 다시 실행 acts on a wrong one', async () => {
    const lists = mediaDocument([mediaItem(1), mediaItem(2)], 3);
    const {library, edit, problems, pushDocument} = setup(mediaFixture(lists));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(3),
    );
    edit.mockResolvedValueOnce({
      ok: true,
      value: {id: mediaId(1), revision: 4},
    });
    expect(await library.deleteMedia(mediaId(1), 'Invented 1')).toBe(true);
    pushDocument(mediaDocument([mediaItem(2)], 4));
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'stale', message: 'newer list'},
    });
    await undoTimeline.replay('undo', () => undefined);
    expect(edit.mock.lastCall?.[0]).toEqual({type: 'media.undoDelete'});
    expect(
      problems.mock.calls.map(([notice]) => [notice.title, notice.meta]),
    ).toEqual([
      [
        '미디어를 변경할 수 없습니다.',
        ['다른 곳에서 먼저 변경되었습니다.', '다시 시도하십시오.'],
      ],
    ]);
    const sent = edit.mock.calls.length;
    await undoTimeline.replay('undo', () => undefined);
    await undoTimeline.replay('redo', () => undefined);
    expect(edit.mock.calls.length).toBe(sent);
  });

  it('deletes every chosen media in order when they go at once, none dropped while the one before waits for main', async () => {
    const lists = mediaDocument([mediaItem(1), mediaItem(2), mediaItem(3)], 3);
    const {library, edit} = setup(mediaFixture(lists));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(3),
    );
    const answers = [1, 2, 3].map(id =>
      library.deleteMedia(mediaId(id), `Invented ${id}`),
    );
    expect(await Promise.all(answers)).toEqual([true, true, true]);
    expect(edit.mock.calls.map(([sent]) => sent)).toEqual(
      [1, 2, 3].map(id => ({type: 'media.delete', mediaId: mediaId(id)})),
    );
  });

  it('takes media out of a playlist and deletes media, reporting a refusal', async () => {
    const lists = mediaDocument([mediaItem(1), mediaItem(2)], 3, {
      playlists: [
        {id: playlistId(1), name: 'Mixed', items: [mediaId(1), mediaId(2)]},
      ],
    });
    const {library, edit, problems} = setup(mediaFixture(lists));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(3),
    );
    const playlist = {
      kind: 'media',
      id: playlistId(1),
      name: 'Mixed',
      items: [mediaId(1), mediaId(2)],
    } as const;
    await library.removeFromPlaylist(playlist, mediaId(9), 'Not in it');
    expect(edit).not.toHaveBeenCalled();
    await library.removeFromPlaylist(playlist, mediaId(1), 'Invented 1');
    expect(edit).toHaveBeenCalledWith({
      type: 'media.playlist.update',
      playlist: {
        kind: 'media',
        value: {id: playlistId(1), name: 'Mixed', items: [mediaId(2)]},
      },
      baseRevision: 3,
    });
    expect(await library.deleteMedia(mediaId(2), 'Invented 2')).toBe(true);
    edit.mockResolvedValue({
      ok: false,
      error: {reason: 'not-found', message: 'This media no longer exists'},
    });
    await library.removeFromPlaylist(playlist, mediaId(2), 'Invented 2');
    expect(await library.deleteMedia(mediaId(2), 'Invented 2')).toBe(false);
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '미디어를 재생목록에서 뺄 수 없습니다.',
      '미디어를 삭제할 수 없습니다.',
    ]);
  });

  it('changes playback properties at the list revision, keeping the others', async () => {
    const lists = mediaDocument(
      [mediaItem(1, {props: {audio: false, end: 'stop'}})],
      6,
    );
    const {library, edit, problems} = setup(mediaFixture(lists));
    await vi.waitFor(() =>
      expect(library.getSnapshot().document?.revision).toBe(6),
    );
    await library.updateProps(mediaId(9), {volume: 50});
    expect(edit).not.toHaveBeenCalled();
    await library.updateProps(mediaId(1), {volume: 50});
    expect(edit).toHaveBeenCalledExactlyOnceWith({
      type: 'media.properties.update',
      mediaId: mediaId(1),
      changes: {props: {audio: false, end: 'stop', volume: 50}},
      baseRevision: 6,
    });
    edit.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'invalid', message: 'Invented range'},
    });
    await library.updateProps(mediaId(1), {in: 9});
    expect(problems.mock.calls.map(([notice]) => notice.title)).toEqual([
      '미디어 속성을 저장할 수 없습니다.',
    ]);
  });
});
