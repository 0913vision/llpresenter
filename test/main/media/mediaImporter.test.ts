import {MEDIA_LIMITS, type MediaItem} from '@core/schema/media/mediaList';
import {getEventListeners} from 'node:events';
import {
  mkdir,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {
  createMediaId,
  createMediaPlaylistId,
  type MediaId,
} from '@core/schema/common/ids';
import {
  parseMediaDocument,
  type MediaEditResult,
  type MediaImportProgress,
} from '@core/schema/media/mediaEdit';
import {expectSuccess} from '@fixtures/core/schema/testHelpers';
import type {MediaDefaults} from '@core/media/importedProps';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {EMPTY_MEDIA_LIST} from '@main/store/settings/defaults';
import {MediaStore, type MediaItemsCommit} from '@main/store/media/mediaStore';
import type {CopyOptions} from '@main/media/copyFile';
import type {Analysis, AnalysisRequest} from '@main/media/mediaAnalyser';
import {
  MAX_IMPORT_JOBS,
  MediaImporter,
  nameOf,
  type ImportStore,
  type MediaImporterOptions,
} from '@main/media/mediaImporter';

function uuid(index: number) {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const PLAYLIST = {kind: 'media', id: createMediaPlaylistId(uuid(900))} as const;

function mockStore(folder: string) {
  const items: MediaItem[] = [];
  const document = expectSuccess(
    parseMediaDocument({
      name: 'media',
      revision: 1,
      access: 'editable',
      value: EMPTY_MEDIA_LIST,
    }),
  );
  const add = vi.fn((commit: MediaItemsCommit): Promise<MediaEditResult> => {
    items.push(...commit.items);
    return Promise.resolve({
      ok: true,
      value: {id: commit.items[0]?.id ?? '', revision: 2},
    });
  });
  const store: ImportStore = {folder, get: () => document, add};
  return {store, items, add};
}

async function setup(options: Partial<MediaImporterOptions> = {}) {
  const root = await makeTempDir();
  const sources = join(root, 'sources');
  const media = join(root, 'media');
  const {store, items, add} = mockStore(media);
  const reports: MediaImportProgress[] = [];
  let next = 0;
  const analyse = vi.fn<(request: AnalysisRequest) => Promise<Analysis>>(() =>
    Promise.resolve({kind: 'read', facts: {}}),
  );
  const saveThumbnail = vi.fn<
    (mediaId: MediaId, jpeg: Uint8Array, file: string) => Promise<void>
  >(() => Promise.resolve());
  const log = recordingLogger();
  const importer = new MediaImporter({
    store: () => Promise.resolve(store),
    report: value => reports.push(value),
    chooseFiles: () => Promise.resolve([]),
    createId: () => createMediaId(uuid(++next)),
    analyse,
    saveThumbnail,
    log,
    ...options,
  });
  onTestFinished(() => importer.dispose());
  const source = async (name: string, text = 'invented media') => {
    await writeFile(join(root, name), text);
    return join(root, name);
  };
  return {
    root,
    sources,
    media,
    importer,
    reports,
    items,
    add,
    source,
    analyse,
    saveThumbnail,
    log,
  };
}

function signal() {
  return new AbortController().signal;
}

const ENDED = new Set(['complete', 'failed', 'cancelled']);

// NOTE(0913vision): Jobs copy real files, which can take over the default
// second when the whole suite runs at once.
// NOTE(0913vision): Real file copies can wait behind concurrent Windows I/O.
const JOB_END_TIMEOUT_MS = 30_000;

async function ended(reports: readonly MediaImportProgress[], count: number) {
  await vi.waitFor(
    () =>
      expect(reports.filter(({phase}) => ENDED.has(phase))).toHaveLength(count),
    {timeout: JOB_END_TIMEOUT_MS},
  );
}

function filesOf(paths: readonly string[]) {
  return {source: {kind: 'files', paths}, playlist: null} as const;
}

describe('media import', () => {
  it('creates a folder from the revision before two imports', async () => {
    const root = await makeTempDir();
    const store = new MediaStore({
      mediaFolder: join(root, 'media'),
      file: join(root, 'media.json'),
      document: mockStore(root).store.get(),
      log: recordingLogger(),
      delayMs: 0,
      files: {
        write: () => Promise.resolve({ok: true, value: undefined}),
        remove: () => Promise.resolve({ok: true, value: undefined}),
      },
    });
    onTestFinished(() => store.dispose());
    const baseRevision = store.get().revision;
    const {importer, reports, source} = await setup({
      store: () => Promise.resolve(store),
    });
    const paths = [await source('one.png'), await source('two.png')];
    await importer.import(filesOf(paths), signal());
    await ended(reports, 2);
    expect(store.get().value.items).toHaveLength(2);
    expect(
      await store.apply({
        type: 'media.folder',
        baseRevision,
        command: {kind: 'create', parent: ''},
      }),
    ).toMatchObject({ok: true, value: {revision: baseRevision + 3}});
    expect(store.get().folders).toHaveLength(1);
  });
  it('queues the files, copies them into the media folder, and adds them to the list and playlist', async () => {
    const {importer, reports, items, add, media, source} = await setup();
    const video = await source('Morning light.mp4');
    const image = await source('Notice.png');
    const queued = await importer.import(
      {source: {kind: 'files', paths: [video, image]}, playlist: PLAYLIST},
      signal(),
    );
    expect(queued).toEqual({
      ok: true,
      value: [
        {
          mediaId: uuid(1),
          fileName: 'Morning light.mp4',
          phase: 'queued',
          percent: 0,
        },
        {mediaId: uuid(2), fileName: 'Notice.png', phase: 'queued', percent: 0},
      ],
    });
    await ended(reports, 2);
    expect(reports.filter(({phase}) => phase === 'complete')).toHaveLength(2);
    expect(reports.find(({phase}) => phase === 'copying')).toBeDefined();
    expect(items).toEqual([
      {
        id: uuid(1),
        name: 'Morning light',
        kind: 'video',
        file: 'Morning light.mp4',
        size: 14,
        props: {audio: false},
      },
      {
        id: uuid(2),
        name: 'Notice',
        kind: 'image',
        file: 'Notice.png',
        size: 14,
      },
    ]);
    expect(add).toHaveBeenCalledWith(expect.anything(), PLAYLIST);
    expect((await readdir(media)).sort()).toEqual([
      'Morning light.mp4',
      'Notice.png',
    ]);
  });

  it('cuts the list name of a file whose name is longer than the name limit, never inside a letter', () => {
    const long = `${'a'.repeat(MEDIA_LIMITS.name - 1)}😀${'b'.repeat(10)}.png`;
    expect(nameOf(long)).toBe('a'.repeat(MEDIA_LIMITS.name - 1));
    expect(nameOf('Morning light.mp4')).toBe('Morning light');
    expect(nameOf('한.png')).toBe('한');
  });

  it('gives each new import the defaults read once for the request, and leaves the media already in the list as they are', async () => {
    let chosen: MediaDefaults = {end: 'stop', fit: 'stretch', audio: true};
    const defaults = vi.fn(() => Promise.resolve(chosen));
    const {importer, reports, items, source} = await setup({defaults});
    const video = await source('Clip.mp4');
    const image = await source('Picture.png');
    const sound = await source('Song.mp3');
    await importer.import(filesOf([video, image, sound]), signal());
    chosen = {end: 'loop', fit: 'fit', audio: false};
    await ended(reports, 3);
    expect(defaults).toHaveBeenCalledOnce();
    expect(items.map(item => item.props)).toEqual([
      {audio: true, end: 'stop', fit: 'stretch'},
      {fit: 'stretch'},
      undefined,
    ]);
    const later = await source('Later.mp4');
    await importer.import(filesOf([later]), signal());
    await ended(reports, 4);
    expect(items[3]?.props).toEqual({audio: false, fit: 'fit'});
    expect(items[0]?.props).toEqual({audio: true, end: 'stop', fit: 'stretch'});
  });

  it('uses the built-in defaults when the new media defaults cannot be read', async () => {
    const {importer, reports, items, source, log} = await setup({
      defaults: () => Promise.reject(new Error('unreadable')),
    });
    await importer.import(filesOf([await source('Clip.mp4')]), signal());
    await ended(reports, 1);
    expect(items[0]?.props).toEqual({audio: false});
    expect(log.messages('warn')).toHaveLength(1);
  });

  it('copies into the chosen folder and uses the actual numbered name', async () => {
    const {importer, items, reports, media, source} = await setup();
    await mkdir(join(media, 'A', 'B'), {recursive: true});
    await writeFile(join(media, 'A', 'B', 'Clip.mp4'), 'first');
    await importer.import(
      {...filesOf([await source('Clip.mp4')]), folder: 'A/B'},
      signal(),
    );
    await ended(reports, 1);
    expect(items[0]).toMatchObject({
      file: 'A/B/Clip (2).mp4',
      name: 'Clip (2)',
    });
  });

  it('refuses a folder that disappeared instead of recreating it', async () => {
    const {importer, items, reports, media, source} = await setup();
    await importer.import(
      {...filesOf([await source('Clip.mp4')]), folder: 'Gone'},
      signal(),
    );
    await ended(reports, 1);
    expect(items).toEqual([]);
    expect(reports.at(-1)).toMatchObject({phase: 'failed'});
    await expect(readdir(join(media, 'Gone'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('leaves a file already in the media folder where it is', async () => {
    const {importer, items, reports, media} = await setup();
    await mkdir(media, {recursive: true});
    const inside = join(media, 'Prelude.mp3');
    await writeFile(inside, 'invented media');
    await importer.import(filesOf([inside]), signal());
    await ended(reports, 1);
    expect(items).toEqual([
      {
        id: uuid(1),
        name: 'Prelude',
        kind: 'audio',
        file: 'Prelude.mp3',
        size: 14,
      },
    ]);
    expect(await readdir(media)).toEqual(['Prelude.mp3']);
    expect(reports.some(report => report.phase === 'copying')).toBe(false);
    expect(reports.at(-1)).toMatchObject({phase: 'complete', percent: 100});
  });

  it('adopts files already in the folder, a picture the app made from slides hidden', async () => {
    const {importer, items, reports, media} = await setup();
    await mkdir(media, {recursive: true});
    const picture = join(media, 'llp-ppt-4f1b.png');
    const background = join(media, '새 배경.mp3');
    await writeFile(picture, 'invented picture');
    await writeFile(background, 'invented sound');
    await importer.adopt([picture, background], signal());
    await ended(reports, 2);
    expect(
      items.map(({name, internal, file}) => ({name, internal, file})),
    ).toEqual([
      {name: 'llp-ppt-4f1b', internal: true, file: 'llp-ppt-4f1b.png'},
      {name: '새 배경', internal: undefined, file: '새 배경.mp3'},
    ]);
    expect(reports.some(report => report.phase === 'copying')).toBe(false);
  });

  it('stores the path inside the media folder for a file chosen through a junction', async () => {
    const {importer, items, reports, media, root} = await setup();
    await mkdir(media, {recursive: true});
    await writeFile(join(media, 'Prelude.mp3'), 'invented media');
    const junction = join(root, 'Shortcut');
    await symlink(media, junction, 'junction');
    await importer.import(filesOf([join(junction, 'Prelude.mp3')]), signal());
    await ended(reports, 1);
    await rm(junction, {recursive: true, force: true});
    expect(items.map(item => item.file)).toEqual(['Prelude.mp3']);
    expect(await readdir(media)).toEqual(['Prelude.mp3']);
    expect(reports.at(-1)).toMatchObject({phase: 'complete'});
  });

  it.each(['failure', 'cancellation'] as const)(
    'keeps an original and removes its copy after analysis %s',
    async outcome => {
      const {importer, reports, source, analyse, add, media} = await setup();
      const file = await source('Original.mp4');
      analyse.mockImplementationOnce(async () => {
        if (outcome === 'cancellation') {
          await importer.cancel(createMediaId(uuid(1)));
        }
        return {
          kind: 'cant-play',
          reason: 'unsupported',
          message: 'Invented decode failure',
        };
      });
      await importer.import(filesOf([file]), signal());
      await ended(reports, 1);
      expect(add).not.toHaveBeenCalled();
      expect(await readFile(file, 'utf8')).toBe('invented media');
      expect(await readdir(media)).toEqual([]);
      expect(reports.at(-1)?.phase).toBe(
        outcome === 'cancellation' ? 'cancelled' : 'failed',
      );
    },
  );

  it('fails an unsupported file at once and never queues it', async () => {
    const {importer, source, add} = await setup();
    const text = await source('words.txt');
    expect(await importer.import(filesOf([text]), signal())).toEqual({
      ok: true,
      value: [
        {
          mediaId: uuid(1),
          fileName: 'words.txt',
          phase: 'failed',
          percent: 0,
          message: '지원하지 않는 형식이므로 미디어를 가져올 수 없습니다.',
        },
      ],
    });
    await importer.dispose();
    expect(add).not.toHaveBeenCalled();
  });

  it('cancels a waiting job and answers a cancel for an ended one', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    const copy = vi.fn(async ({onPercent}: CopyOptions) => {
      onPercent(50);
      await held;
      return {ok: true, value: 14} as const;
    });
    const {importer, reports, add, source} = await setup({copy});
    const first = await source('a.mp4');
    const second = await source('b.mp4');
    await importer.import(filesOf([first, second]), signal());
    expect(await importer.cancel(createMediaId(uuid(2)))).toEqual({
      ok: true,
      value: null,
    });
    release();
    await ended(reports, 2);
    expect(reports.at(-1)).toMatchObject({
      mediaId: uuid(2),
      phase: 'cancelled',
    });
    expect(add).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledOnce();
    expect((await importer.cancel(createMediaId(uuid(2)))).ok).toBe(false);
  });

  it('fails a file the list refuses and removes its copy', async () => {
    const {importer, reports, add, media, source} = await setup();
    add.mockResolvedValueOnce({
      ok: false,
      error: {reason: 'invalid', message: 'Invented refusal'},
    });
    await importer.import(filesOf([await source('c.webm')]), signal());
    await ended(reports, 1);
    expect(reports.at(-1)).toMatchObject({
      phase: 'failed',
      message: '미디어 목록을 저장할 수 없습니다.',
    });
    expect(await readdir(media)).toEqual([]);
  });

  it('imports the files the dialog chooses, and nothing when it is cancelled', async () => {
    const chooseFiles = vi.fn<() => Promise<readonly string[]>>();
    const {importer, items, reports, source} = await setup({chooseFiles});
    chooseFiles.mockResolvedValueOnce([]);
    expect(
      await importer.import(
        {source: {kind: 'dialog'}, playlist: null},
        signal(),
      ),
    ).toEqual({ok: true, value: []});
    chooseFiles.mockResolvedValueOnce([await source('d.jpg')]);
    await importer.import({source: {kind: 'dialog'}, playlist: null}, signal());
    await ended(reports, 1);
    expect(items.map(({name}) => name)).toEqual(['d']);
  });

  it('cancels every job on dispose and waits for the running one', async () => {
    const copy = ({signal: abort}: CopyOptions) =>
      new Promise<{readonly ok: false; readonly error: string}>(resolve => {
        const stopped = () => {
          resolve({ok: false, error: 'Invented abort'});
        };
        if (abort.aborted) stopped();
        else abort.addEventListener('abort', stopped);
      });
    const {importer, reports, add, source} = await setup({copy});
    await importer.import(
      filesOf([await source('f.mp4'), await source('g.mp4')]),
      signal(),
    );
    await importer.dispose();
    expect(reports.filter(({phase}) => phase === 'cancelled')).toHaveLength(2);
    expect(add).not.toHaveBeenCalled();
  });

  it('refuses more jobs than it may hold, and new imports once closed', async () => {
    const {importer, source} = await setup({
      copy: () => new Promise(() => undefined),
    });
    const file = await source('e.png');
    const many = Array.from({length: MAX_IMPORT_JOBS + 1}, () => file);
    expect((await importer.import(filesOf(many), signal())).ok).toBe(false);
    const closing = new AbortController();
    closing.abort();
    expect((await importer.import(filesOf([file]), closing.signal)).ok).toBe(
      false,
    );
  });
});

describe('media import boundaries', () => {
  it('completes and keeps the files when the list applies an item but cannot save it', async () => {
    const {importer, reports, add, media, source} = await setup();
    add.mockResolvedValue({
      ok: false,
      error: {
        reason: 'write-failed',
        message: 'Invented full disk',
        applied: {id: uuid(1), revision: 2},
        unchangedFiles: [],
      },
    });
    const original = await source('Kept.png', 'invented');

    await importer.import(filesOf([original]), signal());
    await ended(reports, 1);

    expect(reports.at(-1)).toMatchObject({phase: 'complete'});
    expect((await readdir(media)).sort()).toEqual(['.imports', 'Kept.png']);
    expect(await readFile(original, 'utf8')).toBe('invented');
  });

  it('asks for files at once while another job is still running', async () => {
    let finish: (value: Analysis) => void = () => undefined;
    const chooseFiles = vi.fn(() => Promise.resolve([]));
    const {importer, analyse, source} = await setup({chooseFiles});
    analyse.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    await importer.import(filesOf([await source('Busy.png')]), signal());
    await vi.waitFor(() => expect(analyse).toHaveBeenCalledOnce());

    expect(
      await importer.import(
        {source: {kind: 'dialog'}, playlist: null},
        signal(),
      ),
    ).toEqual({ok: true, value: []});
    expect(chooseFiles).toHaveBeenCalledOnce();
    finish({kind: 'read', facts: {}});
  });

  it('stops following the shared backend signal when each job ends', async () => {
    const {importer, reports, source} = await setup();
    const shared = new AbortController();
    for (const name of ['h.png', 'i.png', 'j.png']) {
      await importer.import(filesOf([await source(name)]), shared.signal);
    }
    await ended(reports, 3);
    expect(getEventListeners(shared.signal, 'abort')).toHaveLength(0);
  });

  it('removes the copy when a cancel wins after the copy and before the list', async () => {
    let cancel: () => Promise<unknown> = () => Promise.resolve();
    const copy = vi.fn(async ({to}: CopyOptions) => {
      await mkdir(dirname(to), {recursive: true});
      await writeFile(to, 'invented');
      await cancel();
      return {ok: true, value: 8} as const;
    });
    const {importer, reports, add, media, source} = await setup({copy});
    cancel = () => importer.cancel(createMediaId(uuid(1)));
    await importer.import(filesOf([await source('k.mp4')]), signal());
    await ended(reports, 1);
    expect(reports.at(-1)).toMatchObject({phase: 'cancelled'});
    expect(add).not.toHaveBeenCalled();
    expect(await readdir(media)).toEqual([]);
  });

  it('refuses a cancel once the item is joining the media list', async () => {
    const {importer, reports, add, media, source} = await setup();
    let admit: () => void = () => undefined;
    add.mockImplementationOnce(
      commit =>
        new Promise(resolve => {
          admit = () => {
            resolve({
              ok: true,
              value: {id: commit.items[0]?.id ?? '', revision: 2},
            });
          };
        }),
    );
    await importer.import(filesOf([await source('l.webm')]), signal());
    await vi.waitFor(() => expect(add).toHaveBeenCalledOnce(), {
      timeout: JOB_END_TIMEOUT_MS,
    });
    expect(await importer.cancel(createMediaId(uuid(1)))).toMatchObject({
      ok: false,
      error: {reason: 'invalid'},
    });
    admit();
    await ended(reports, 1);
    expect(reports.at(-1)).toMatchObject({phase: 'complete'});
    expect(await readdir(media)).toEqual(['l.webm']);
  });

  it('analyses each copied file, adds its duration and size, and keeps its thumbnail', async () => {
    const {importer, reports, items, analyse, saveThumbnail, media, source} =
      await setup();
    analyse.mockResolvedValue({
      kind: 'read',
      facts: {
        duration: 12.5,
        width: 1920,
        height: 1080,
        thumbnail: Buffer.from([1]),
      },
    });
    await importer.import(filesOf([await source('Dawn.mp4')]), signal());
    await ended(reports, 1);
    expect(
      reports.slice(-2).map(({phase, percent}) => [phase, percent]),
    ).toEqual([
      ['analysing', 100],
      ['complete', 100],
    ]);
    const request = analyse.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      file: join(media, 'Dawn.mp4'),
      kind: 'video',
      thumbnail: true,
    });
    expect(request?.signal?.aborted).toBe(false);
    expect(items[0]).toMatchObject({duration: 12.5, width: 1920, height: 1080});
    expect(items[0]).not.toHaveProperty('thumbnail');
    expect(saveThumbnail).toHaveBeenCalledExactlyOnceWith(
      uuid(1),
      Buffer.from([1]),
      join(media, 'Dawn.mp4'),
    );
  });

  it.each([
    ['empty.jpg', 'unsupported'],
    ['text.png', 'decode'],
  ] as const)(
    'reports that %s cannot open through both import paths',
    async (name, reason) => {
      const chooseFiles = vi.fn<() => Promise<readonly string[]>>();
      const {importer, reports, analyse, source} = await setup({chooseFiles});
      const file = await source(name, name === 'empty.jpg' ? '' : 'text');
      analyse.mockResolvedValue({
        kind: 'cant-play',
        reason,
        message: 'Invalid image',
      });
      chooseFiles.mockResolvedValue([file]);
      await importer.import(filesOf([file]), signal());
      await ended(reports, 1);
      await importer.import(
        {source: {kind: 'dialog'}, playlist: null},
        signal(),
      );
      await ended(reports, 2);
      expect(reports.filter(report => report.phase === 'failed')).toMatchObject(
        [
          {message: '이 파일을 열 수 없습니다.'},
          {message: '이 파일을 열 수 없습니다.'},
        ],
      );
    },
  );

  it.each([
    ['Odd.mov', 'unsupported'],
    ['Odd.mp3', 'decode'],
  ] as const)(
    'reports that %s cannot play and removes its copy',
    async (name, reason) => {
      const {importer, reports, items, analyse, media, source, log} =
        await setup();
      analyse.mockResolvedValue({
        kind: 'cant-play',
        reason,
        message: 'Invented demuxer error',
      });
      await importer.import(filesOf([await source(name)]), signal());
      await ended(reports, 1);
      expect(reports.at(-1)).toMatchObject({
        phase: 'failed',
        message: '이 파일을 재생할 수 없습니다.',
      });
      expect(items).toEqual([]);
      expect(await readdir(media)).toEqual([]);
      expect(log.messages('info')).toEqual(['imported media can not play']);
    },
  );

  it('adds a file analysis could not read without its facts', async () => {
    const {importer, reports, items, analyse, source, log} = await setup();
    analyse.mockResolvedValue({
      kind: 'unavailable',
      message: 'The analysis timed out',
    });
    await importer.import(filesOf([await source('Slow.mp4')]), signal());
    await ended(reports, 1);
    expect(reports.at(-1)).toMatchObject({phase: 'complete'});
    expect(items[0]).not.toHaveProperty('duration');
    expect(log.messages('warn')).toEqual(['imported media was not analysed']);
  });

  it('cancels a job while its file is analysed and removes the copy', async () => {
    const {importer, reports, items, analyse, media, source} = await setup();
    let finish: (analysis: Analysis) => void = () => undefined;
    analyse.mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const queued = await importer.import(
      filesOf([await source('Long.mp4')]),
      signal(),
    );
    await vi.waitFor(() => expect(analyse).toHaveBeenCalledOnce());
    const mediaId = queued.ok ? queued.value[0]?.mediaId : undefined;
    expect(await importer.cancel(createMediaId(mediaId ?? ''))).toEqual({
      ok: true,
      value: null,
    });
    expect(analyse.mock.calls[0]?.[0].signal?.aborted).toBe(true);
    finish({kind: 'read', facts: {duration: 1}});
    await ended(reports, 1);
    expect(reports.at(-1)).toMatchObject({phase: 'cancelled'});
    expect(items).toEqual([]);
    expect(await readdir(media)).toEqual([]);
  });

  it('saves the thumbnail only after the list has added the item', async () => {
    let saved: (result: MediaEditResult) => void = () => undefined;
    const {importer, reports, analyse, add, saveThumbnail, source} =
      await setup();
    analyse.mockResolvedValue({
      kind: 'read',
      facts: {thumbnail: Uint8Array.from([1])},
    });
    add.mockImplementation(
      () =>
        new Promise(resolve => {
          saved = resolve;
        }),
    );

    await importer.import(filesOf([await source('Dawn.mp4')]), signal());
    await vi.waitFor(() => expect(add).toHaveBeenCalledOnce(), {
      timeout: JOB_END_TIMEOUT_MS,
    });
    expect(saveThumbnail).not.toHaveBeenCalled();

    saved({ok: true, value: {id: uuid(1), revision: 2}});
    await ended(reports, 1);
    expect(saveThumbnail).toHaveBeenCalledExactlyOnceWith(
      uuid(1),
      Uint8Array.from([1]),
      expect.any(String),
    );
  });
});
