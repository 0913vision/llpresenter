import {readdir, readFile, writeFile} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {BrowserWindow} from 'electron';
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {textImportEndpoints} from '@contracts/ipc/textImport';
import {powerpointEndpoints} from '@contracts/ipc/powerpoint';
import {registerPowerPointImport} from '@main/import/powerpoint/registerPowerPoint';
import {makeTempDir} from '@fixtures/tempDir';
import {registerTextImport} from '@main/import/text/registerTextImport';
import {TEST_IMPORT_FILE_VARIABLE} from '@main/import/testImportFile';
import {TEXT_IMPORT_LIMITS} from '@core/schema/songs/textImportLimits';
import {convertTextImport} from '@core/songs/textImport';
import {readTextImport} from '@main/import/text/read';

vi.mock('@main/import/text/read', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@main/import/text/read')>();
  return {...actual, readTextImport: vi.fn(actual.readTextImport)};
});
vi.mock('@core/songs/textImport', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@core/songs/textImport')>();
  return {...actual, convertTextImport: vi.fn(actual.convertTextImport)};
});

interface Selection {
  readonly canceled: boolean;
  readonly filePaths: string[];
}

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);
const electron = vi.hoisted(() => ({
  chooseFile: vi.fn<() => Promise<Selection>>(),
  readClipboard: vi.fn<() => Promise<string>>(),
  destroyed: false,
  tempDir: '',
}));

vi.mock('electron', () => ({
  app: {getPath: () => electron.tempDir},
  BrowserWindow: class {
    isDestroyed() {
      return electron.destroyed;
    }
  },
  clipboard: {readText: electron.readClipboard},
  dialog: {showOpenDialog: electron.chooseFile},
  ipcMain: ipc.ipcMain,
}));

beforeEach(() => {
  ipc.handlers.clear();
  electron.chooseFile
    .mockReset()
    .mockResolvedValue({canceled: true, filePaths: []});
  electron.readClipboard.mockReset().mockResolvedValue('Clipboard lyrics');
  electron.destroyed = false;
});

/** A window that asks, which hears what goes on meanwhile. */
function windowOf(send = vi.fn()) {
  return {id: 1, isDestroyed: () => false, send};
}

/** The handler of a channel, which a test can call after it is removed. */
function handler(channel: string) {
  const found = ipc.handlers.get(channel);
  if (found === undefined) throw new Error(`No handler for ${channel}`);
  return (value?: unknown, sender = windowOf()) =>
    found({sender, senderFrame: undefined}, value);
}

function setup(windowMode: 'normal' | 'offscreen' = 'normal') {
  const control = new BrowserWindow({show: false});
  const log = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: async () => undefined,
  };
  const stop = registerTextImport({control, windowMode, log});
  onTestFinished(stop);
  return {control, log, stop};
}

const readRequest = {source: 'file', encoding: 'auto'};

describe('PowerPoint import', () => {
  it('cancels a read while the file picker is open', async () => {
    const {control, log} = setup();
    let choose: (selection: Selection) => void = () => undefined;
    electron.chooseFile.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          choose = resolve;
        }),
    );
    const jobs = {
      run: vi.fn(async () => null),
      cancel: vi.fn(),
      dispose: vi.fn(),
    };
    onTestFinished(
      registerPowerPointImport({control, windowMode: 'normal', log}, jobs),
    );
    const pending = handler(powerpointEndpoints.read.channel)();
    await vi.waitFor(() => expect(electron.chooseFile).toHaveBeenCalled());
    expect(await handler(powerpointEndpoints.cancelRead.channel)()).toBe(true);
    choose({canceled: false, filePaths: ['deck.pptx']});
    expect(await pending).toEqual({ok: true, value: null});
    expect(jobs.run).not.toHaveBeenCalled();
    expect(jobs.cancel).toHaveBeenCalledWith('read');
  });

  it('discards a read that completes after cancellation', async () => {
    const {control, log} = setup();
    let finish: (value: unknown) => void = () => undefined;
    const jobs = {
      run: vi.fn(
        () =>
          new Promise<unknown>(resolve => {
            finish = resolve;
          }),
      ),
      cancel: vi.fn(),
      dispose: vi.fn(),
    };
    onTestFinished(
      registerPowerPointImport({control, windowMode: 'normal', log}, jobs),
    );
    electron.chooseFile.mockResolvedValueOnce({
      canceled: false,
      filePaths: ['deck.pptx'],
    });
    const send = vi.fn();
    const pending = handler(powerpointEndpoints.read.channel)(
      undefined,
      windowOf(send),
    );
    await vi.waitFor(() => expect(jobs.run).toHaveBeenCalledOnce());
    expect(send).toHaveBeenCalledExactlyOnceWith(
      powerpointEndpoints.reading.channel,
      {fileName: 'deck.pptx'},
    );
    expect(await handler(powerpointEndpoints.cancelRead.channel)()).toBe(true);
    finish({digest: 'a'.repeat(64), widescreen: true, slides: []});
    expect(await pending).toEqual({ok: true, value: null});
    expect(jobs.cancel).toHaveBeenCalledWith('read');
  });

  it('exports an ASCII-named copy and removes it while retaining the original and exported slides', async () => {
    const {control, log} = setup();
    electron.tempDir = await makeTempDir();
    const source = join(electron.tempDir, '열린 파일.PPTM');
    await writeFile(source, 'original deck');
    const images = {
      run: vi.fn(
        async (
          path: string,
          directory: string,
          progress: (done: number, total: number, number: number) => void,
        ) => {
          expect(path).not.toBe(source);
          expect(basename(path)).toBe('presentation.pptm');
          expect(await readFile(path, 'utf8')).toBe('original deck');
          await writeFile(join(directory, 'llp-ppt-0001.png'), 'slide');
          progress(1, 1, 1);
          return 'ok' as const;
        },
      ),
      cancel: vi.fn(),
    };
    const jobs = {
      run: vi.fn(async () => ({widescreen: true})),
      dispose: vi.fn(),
    };
    onTestFinished(
      registerPowerPointImport(
        {control, windowMode: 'normal', log},
        jobs,
        images,
      ),
    );
    electron.chooseFile.mockResolvedValueOnce({
      canceled: false,
      filePaths: [source],
    });
    const send = vi.fn();
    const result = await handler(powerpointEndpoints.images.channel)(
      undefined,
      windowOf(send),
    );
    expect(send.mock.calls).toEqual([
      [powerpointEndpoints.reading.channel, {fileName: '열린 파일.PPTM'}],
      [powerpointEndpoints.imageProgress.channel, {done: 1, total: 1}],
    ]);
    expect(result).toMatchObject({
      ok: true,
      value: {fileName: '열린 파일.PPTM', slides: [{number: 1}]},
    });
    const exported = images.run.mock.calls[0]?.[0];
    if (!exported) throw new Error('Missing temporary copy');
    expect(await readdir(dirname(exported))).toEqual(['llp-ppt-0001.png']);
    expect(await readFile(source, 'utf8')).toBe('original deck');
    expect(
      await handler(powerpointEndpoints.release.channel)({
        path: join(dirname(exported), 'llp-ppt-0001.png'),
      }),
    ).toBe(true);
    expect(await readdir(electron.tempDir)).toEqual(['열린 파일.PPTM']);
  });

  it.each([
    [
      'unavailable',
      'PowerPoint 파일을 가져오지 못했습니다. PowerPoint를 사용할 수 없습니다.',
    ],
    [
      'unresponsive',
      'PowerPoint 파일을 가져오지 못했습니다. PowerPoint가 응답하지 않습니다. PowerPoint를 닫은 뒤 다시 가져오십시오.',
    ],
    ['file', 'PowerPoint 파일을 읽을 수 없습니다.'],
  ] as const)(
    'reports %s and removes the temporary copy',
    async (failure, message) => {
      const {control, log} = setup();
      electron.tempDir = await makeTempDir();
      const source = join(electron.tempDir, 'original.pptx');
      await writeFile(source, 'deck');
      const images = {run: vi.fn(async () => failure), cancel: vi.fn()};
      const jobs = {
        run: vi.fn(async () => ({widescreen: true})),
        dispose: vi.fn(),
      };
      onTestFinished(
        registerPowerPointImport(
          {control, windowMode: 'normal', log},
          jobs,
          images,
        ),
      );
      electron.chooseFile.mockResolvedValueOnce({
        canceled: false,
        filePaths: [source],
      });
      expect(await handler(powerpointEndpoints.images.channel)()).toEqual({
        ok: false,
        message,
        ...(failure === 'unavailable' || failure === 'unresponsive'
          ? {failure}
          : {}),
      });
      expect(await readdir(electron.tempDir)).toEqual(['original.pptx']);
    },
  );

  it('reports an unreadable source without starting PowerPoint', async () => {
    const {control, log} = setup();
    electron.tempDir = await makeTempDir();
    const images = {run: vi.fn(async () => 'ok' as const), cancel: vi.fn()};
    const jobs = {run: vi.fn(async () => null), dispose: vi.fn()};
    onTestFinished(
      registerPowerPointImport(
        {control, windowMode: 'normal', log},
        jobs,
        images,
      ),
    );
    electron.chooseFile.mockResolvedValueOnce({
      canceled: false,
      filePaths: [join(electron.tempDir, 'missing.pptx')],
    });
    expect(await handler(powerpointEndpoints.images.channel)()).toEqual({
      ok: false,
      message: 'PowerPoint 파일을 읽을 수 없습니다.',
    });
    expect(images.run).not.toHaveBeenCalled();
    expect(await readdir(electron.tempDir)).toEqual([]);
  });
  it.each(['read', 'images'] as const)(
    'cancels an in-flight .ppt conversion and removes its copies for %s',
    async kind => {
      const {control, log} = setup();
      electron.tempDir = await makeTempDir();
      const source = join(electron.tempDir, 'old.ppt');
      await writeFile(source, 'original');
      let finish: (result: 'cancelled') => void = () => undefined;
      const converter = {
        run: vi.fn(
          () =>
            new Promise<'cancelled'>(resolve => {
              finish = resolve;
            }),
        ),
        cancel: vi.fn(() => finish('cancelled')),
      };
      const jobs = {run: vi.fn(async () => null), dispose: vi.fn()};
      const images = {run: vi.fn(async () => 'ok' as const), cancel: vi.fn()};
      onTestFinished(
        registerPowerPointImport({control, windowMode: 'normal', log}, jobs, {
          ...images,
          converter,
        }),
      );
      electron.chooseFile.mockResolvedValue({
        canceled: false,
        filePaths: [source],
      });
      const pending = handler(powerpointEndpoints[kind].channel)();
      await vi.waitFor(() => expect(converter.run).toHaveBeenCalledOnce());
      const cancel = kind === 'read' ? 'cancelRead' : 'cancelImages';
      expect(await handler(powerpointEndpoints[cancel].channel)()).toBe(true);
      expect(await pending).toEqual({ok: true, value: null});
      expect(jobs.run).not.toHaveBeenCalled();
      expect(await readdir(electron.tempDir)).toEqual(['old.ppt']);
    },
  );

  it.each(['read', 'images'] as const)(
    'reports unavailable PowerPoint while converting .ppt for %s',
    async kind => {
      const {control, log} = setup();
      electron.tempDir = await makeTempDir();
      const source = join(electron.tempDir, 'old.ppt');
      await writeFile(source, 'original');
      const converter = {
        run: vi.fn(async () => 'unavailable' as const),
        cancel: vi.fn(),
      };
      const jobs = {run: vi.fn(async () => null), dispose: vi.fn()};
      const images = {run: vi.fn(async () => 'ok' as const), cancel: vi.fn()};
      onTestFinished(
        registerPowerPointImport({control, windowMode: 'normal', log}, jobs, {
          ...images,
          converter,
        }),
      );
      electron.chooseFile.mockResolvedValue({
        canceled: false,
        filePaths: [source],
      });
      expect(await handler(powerpointEndpoints[kind].channel)()).toEqual({
        ok: false,
        message:
          'PowerPoint 파일을 가져오지 못했습니다. PowerPoint를 사용할 수 있는 PC에서 가져오십시오.',
        ...(kind === 'images' ? {failure: 'unavailable'} : {}),
      });
      expect(jobs.run).not.toHaveBeenCalled();
      expect(await readdir(electron.tempDir)).toEqual(['old.ppt']);
    },
  );
});

describe('clipboard availability', () => {
  it.each([
    {text: 'Invented text', available: true},
    {text: '', available: false},
    {text: ' \n\t', available: false},
    {text: 'a'.repeat(TEXT_IMPORT_LIMITS.characters + 1), available: false},
  ])(
    'checks usable text without returning it ($available)',
    async ({text, available}) => {
      setup();
      electron.readClipboard.mockResolvedValueOnce(text);
      expect(
        await handler(textImportEndpoints.clipboardAvailable.channel)(),
      ).toBe(available);
      expect(electron.chooseFile).not.toHaveBeenCalled();
    },
  );

  it('coalesces queries, permits a file read, and drops availability after cleanup', async () => {
    const {stop} = setup();
    let resolve: (value: string) => void = () => undefined;
    electron.readClipboard.mockReturnValueOnce(
      new Promise(finish => {
        resolve = finish;
      }),
    );
    const query = handler(textImportEndpoints.clipboardAvailable.channel);
    const first = query();
    expect(query()).toBe(first);
    expect(electron.readClipboard).toHaveBeenCalledOnce();
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest),
    ).toEqual({
      ok: true,
      value: null,
    });
    stop();
    resolve('Invented text');
    expect(await first).toBe(false);
    expect(await query()).toBe(false);
    expect(ipc.open()).toBe(0);
  });

  it('logs a failed query and reports unavailable', async () => {
    const {log} = setup();
    electron.readClipboard.mockRejectedValueOnce(
      new Error('Clipboard unavailable'),
    );
    expect(
      await handler(textImportEndpoints.clipboardAvailable.channel)(),
    ).toBe(false);
    expect(log.warn).toHaveBeenCalledOnce();
  });
});
const previewRequest = {
  source: {
    source: 'clipboard',
    fileName: null,
    text: '[후렴]\nTitle\nOne\nTwo',
  },
  options: {
    split: 'lineBreak',
    unitsPerSlide: 2,
    labels: 'bracketLine',
    firstLine: 'title',
  },
};

describe('text import IPC registration', () => {
  it('leaves a cancelled file picker quiet', async () => {
    setup();
    const caller = windowOf();
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest, caller),
    ).toEqual({ok: true, value: null});
    expect(caller.send).not.toHaveBeenCalled();
  });
  it('reads a valid request through the file dialog and previews a valid one with the converter', async () => {
    const {control, log} = setup();
    const file = {
      source: 'file',
      fileName: 'Example.txt',
      text: 'One',
    } as const;
    vi.mocked(readTextImport).mockImplementationOnce(
      async (_request, inputs) => {
        expect(await inputs.chooseFile()).toBe('C:/data/Example.txt');
        return {ok: true, value: file};
      },
    );
    electron.chooseFile.mockResolvedValueOnce({
      canceled: false,
      filePaths: ['C:/data/Example.txt'],
    });

    const caller = windowOf();
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest, caller),
    ).toEqual({ok: true, value: file});
    expect(caller.send).toHaveBeenCalledExactlyOnceWith(
      textImportEndpoints.reading.channel,
      'Example.txt',
    );
    expect(readTextImport).toHaveBeenLastCalledWith(
      readRequest,
      expect.anything(),
    );
    expect(electron.chooseFile).toHaveBeenCalledExactlyOnceWith(control, {
      defaultPath: electron.tempDir,
      properties: ['openFile'],
      filters: [{name: '텍스트 파일', extensions: ['txt']}],
    });

    const converted: ReturnType<typeof convertTextImport> = {
      ok: true,
      value: {title: 'Title', slides: []},
    };
    vi.mocked(convertTextImport).mockReturnValueOnce(converted);
    expect(
      handler(textImportEndpoints.previewText.channel)(previewRequest),
    ).toBe(converted);
    expect(convertTextImport).toHaveBeenLastCalledWith(previewRequest);
    expect(log.warn).not.toHaveBeenCalled();
  });

  it('reads the file chosen last again, without a dialog, when asked to', async () => {
    setup();
    const file = {
      source: 'file',
      fileName: 'Example.txt',
      text: 'One',
    } as const;
    const chosen: string[] = [];
    const reading = async (
      _request: unknown,
      inputs: {readonly chooseFile: () => Promise<string | null>},
    ) => {
      const path = await inputs.chooseFile();
      if (path !== null) chosen.push(path);
      return {ok: true, value: file} as const;
    };
    vi.mocked(readTextImport)
      .mockImplementationOnce(reading)
      .mockImplementationOnce(reading);
    electron.chooseFile.mockResolvedValueOnce({
      canceled: false,
      filePaths: ['C:/data/Example.txt'],
    });
    const read = handler(textImportEndpoints.readText.channel);
    await read(readRequest);
    await read({...readRequest, encoding: 'cp949', again: true});

    expect(chosen).toEqual(['C:/data/Example.txt', 'C:/data/Example.txt']);
    expect(electron.chooseFile).toHaveBeenCalledOnce();
  });

  it('awaits clipboard text, preserves cancellation, and resets after input failure', async () => {
    const {log} = setup();
    const read = handler(textImportEndpoints.readText.channel);
    expect(await read(readRequest)).toEqual({ok: true, value: null});
    electron.readClipboard.mockRejectedValueOnce(new Error('Clipboard busy'));
    expect(await read({source: 'clipboard', encoding: 'auto'})).toMatchObject({
      ok: false,
      error: {reason: 'read-failed'},
    });
    expect(log.warn).toHaveBeenCalledOnce();
    expect(await read({source: 'clipboard', encoding: 'auto'})).toEqual({
      ok: true,
      value: {source: 'clipboard', fileName: null, text: 'Clipboard lyrics'},
    });
  });

  it('drops and logs malformed requests before opening a dialog or reading the clipboard', async () => {
    const {log} = setup();
    const invalidRead = await handler(textImportEndpoints.readText.channel)({
      source: 'path',
      path: 'Example.txt',
      encoding: 'auto',
    });
    const invalidPreview = handler(textImportEndpoints.previewText.channel)({
      ...previewRequest,
      options: {...previewRequest.options, unitsPerSlide: 0},
    });
    expect(invalidRead).toMatchObject({ok: false, error: {reason: 'invalid'}});
    expect(invalidPreview).toMatchObject({
      ok: false,
      error: {reason: 'invalid'},
    });
    expect(electron.chooseFile).not.toHaveBeenCalled();
    expect(electron.readClipboard).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it('refuses native file dialogs in offscreen mode or after the control window closes', async () => {
    setup('offscreen');
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest),
    ).toMatchObject({ok: false, error: {reason: 'read-failed'}});
    expect(electron.chooseFile).not.toHaveBeenCalled();
  });

  it('reads the injected file in offscreen mode and ignores it in normal mode', async () => {
    const file = join(await makeTempDir(), 'Injected.txt');
    await writeFile(file, 'Injected lyrics', 'utf8');
    vi.stubEnv(TEST_IMPORT_FILE_VARIABLE, file);
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const offscreen = setup('offscreen');
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest),
    ).toMatchObject({
      ok: true,
      value: {fileName: 'Injected.txt', text: 'Injected lyrics'},
    });
    expect(electron.chooseFile).not.toHaveBeenCalled();
    offscreen.stop();
    setup();
    await handler(textImportEndpoints.readText.channel)(readRequest);
    expect(electron.chooseFile).toHaveBeenCalledOnce();
  });

  it('refuses a native dialog after the control window closes', async () => {
    setup();
    electron.destroyed = true;
    expect(
      await handler(textImportEndpoints.readText.channel)(readRequest),
    ).toMatchObject({ok: false, error: {reason: 'read-failed'}});
    expect(electron.chooseFile).not.toHaveBeenCalled();
  });

  it('permits only one pending read and removes handlers before dropping a late result', async () => {
    const {stop} = setup();
    let resolve: (value: Selection) => void = () => {
      throw new Error('No pending selection');
    };
    electron.chooseFile.mockReturnValueOnce(
      new Promise<Selection>(done => {
        resolve = done;
      }),
    );
    const read = handler(textImportEndpoints.readText.channel);
    const preview = handler(textImportEndpoints.previewText.channel);
    const pending = read(readRequest);
    expect(await read(readRequest)).toMatchObject({
      ok: false,
      error: {reason: 'read-failed'},
    });
    expect(electron.chooseFile).toHaveBeenCalledOnce();
    stop();
    stop();
    expect(ipc.open()).toBe(0);
    resolve({canceled: true, filePaths: []});
    expect(await pending).toMatchObject({
      ok: false,
      error: {reason: 'read-failed'},
    });
    expect(await read(readRequest)).toMatchObject({
      ok: false,
      error: {reason: 'read-failed'},
    });
    expect(preview(previewRequest)).toMatchObject({
      ok: false,
      error: {reason: 'invalid'},
    });
  });
});
