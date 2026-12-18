import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {writeFileAtomically} from '@main/base/files/atomicWrite';
import {
  createScreenId,
  macroCollectionIdSchema,
  serviceIdSchema,
} from '@core/schema/common/ids';
import {testId} from '@fixtures/core/schema/testHelpers';
import {makeTempDir} from '@fixtures/tempDir';
import type {Logger} from '@main/base/log';
import {UiStateStore} from '@main/uiState/uiStateStore';
import {openAppConfig} from '@main/store/locations/appConfigFile';
import type {WriteResult} from '@main/store/files/fileWriter';
import {SUNDAY_ID, writeJson} from '@fixtures/main/store/testFiles';
import {MAX_PLUGINS} from '@core/schema/plugins/manifest';

const SUNDAY = testId(serviceIdSchema, SUNDAY_ID);

const BROKEN =
  'app.json is broken, so the app keeps it as it is and never writes over it';
const NEWER =
  'app.json comes from a newer app version, so the app never writes over it';

function mockLog() {
  return {
    info: vi.fn<Logger['info']>(),
    warn: vi.fn<Logger['warn']>(),
    error: vi.fn<Logger['error']>(),
    flush: () => Promise.resolve(),
  } satisfies Logger;
}

async function appJson(): Promise<string> {
  return join(await makeTempDir(), 'app.json');
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, 'utf8'));
}

it('persists remembered views and preferences across reopen, including clearing a collection', async () => {
  const file = await appJson();
  const config = await openAppConfig({file, log: mockLog()});
  const store = new UiStateStore(config);
  store.setRememberedView({
    previewBig: createScreenId('00000000-0000-4000-8000-000000000001'),
    previewBigVisible: false,
    macroView: 'list',
    macroCollection: testId(
      macroCollectionIdSchema,
      '00000000-0000-4000-8000-000000000002',
    ),
    showToolTab: 'timer',
    broadcastDescriptionHeight: 215,
    kakaoMessageHeight: 190,
  });
  config.setPreferencesPage('media');
  config.setPreferencesWindow({
    x: 1,
    y: 2,
    width: 1300,
    height: 900,
    maximized: false,
  });
  await config.flush();
  const reopened = await openAppConfig({file, log: mockLog()});
  expect(new UiStateStore(reopened).state.broadcastDescriptionHeight).toBe(215);
  expect(new UiStateStore(reopened).state.kakaoMessageHeight).toBe(190);
  expect(reopened.read()).toMatchObject({
    macroView: 'list',
    showToolTab: 'timer',
    macroCollection: '00000000-0000-4000-8000-000000000002',
    previewBig: '00000000-0000-4000-8000-000000000001',
    previewBigVisible: false,
  });
  expect(reopened.preferencesPage).toBe('media');
  expect(reopened.preferencesWindow?.width).toBe(1300);
  new UiStateStore(reopened).setRememberedView({
    macroCollection: null,
  });
  await reopened.flush();
  const final = await openAppConfig({file, log: mockLog()});
  expect(final.read().macroCollection).toBeUndefined();
  config.dispose();
  reopened.dispose();
  final.dispose();
});

it('persists plugin placements by ID and keeps the most recently used placements at the cap', async () => {
  const file = await appJson();
  const config = await openAppConfig({file, log: mockLog()});
  onTestFinished(() => config.dispose());
  const bounds = {x: 100, y: 20, width: 480, height: 343, maximized: false};
  for (let index = 0; index < MAX_PLUGINS; index++) {
    config.setPluginWindow({...bounds, id: `plugin-${index}`});
  }
  config.setPluginWindow({...bounds, id: 'plugin-0', x: -500});
  config.setPluginWindow({...bounds, id: 'clock', width: 500});
  await config.flush();

  const reopened = await openAppConfig({file, log: mockLog()});
  onTestFinished(() => reopened.dispose());
  expect(reopened.pluginWindow('plugin-0')).toEqual({
    ...bounds,
    id: 'plugin-0',
    x: -500,
  });
  expect(reopened.pluginWindow('plugin-1')).toBeUndefined();
  expect(reopened.pluginWindow('plugin-2')).toEqual({
    ...bounds,
    id: 'plugin-2',
  });
  expect(reopened.pluginWindow('clock')).toEqual({
    ...bounds,
    id: 'clock',
    width: 500,
  });
});

describe('openAppConfig with a broken app.json (qa C19)', () => {
  it('persists the screen settings window without overwriting other UI fields', async () => {
    const file = await appJson();
    const config = await openAppConfig({file, log: mockLog()});
    onTestFinished(() => config.dispose());
    const placement = {
      x: -1400,
      y: 20,
      width: 1400,
      height: 800,
      maximized: false,
    };
    config.setScreensWindow(placement);
    config.change({mediaStrip: false});
    await config.flush();
    expect(await readJson(file)).toMatchObject({
      screensWindow: placement,
      mediaStrip: false,
    });
    const reopened = await openAppConfig({file, log: mockLog()});
    onTestFinished(() => reopened.dispose());
    expect(reopened.screensWindow).toEqual(placement);
  });
  it('keeps an invalid UTF-8 app.json unchanged after in-memory edits', async () => {
    const file = await appJson();
    const bytes = Buffer.concat([
      Buffer.from('{"format":"llapp","schemaVersion":1,"future":"'),
      Buffer.from([0xff]),
      Buffer.from('"}'),
    ]);
    await writeFile(file, bytes);
    const config = await openAppConfig({file, log: mockLog()});
    onTestFinished(() => config.dispose());
    expect(config.isBroken).toBe(true);
    config.change({mediaStrip: false});
    await config.flush();
    expect(await readFile(file)).toEqual(bytes);
  });

  it('stores a chosen library folder, keeps the other fields, and reopens with it', async () => {
    const file = await appJson();
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      future: {keep: true},
    });
    const config = await openAppConfig({file, log: mockLog()});
    const folder = join(await makeTempDir(), 'Songs');

    config.setLibraryLocation('songsPath', folder);
    await config.flush();
    config.dispose();

    expect(config.libraryLocations).toEqual({songsPath: folder});
    expect(await readJson(file)).toMatchObject({
      songsPath: folder,
      future: {keep: true},
    });
    const reopened = await openAppConfig({file, log: mockLog()});
    onTestFinished(() => reopened.dispose());
    expect(reopened.libraryLocations).toEqual({songsPath: folder});
  });

  it('reports a file of a newer version as read-only and never writes it', async () => {
    const file = await appJson();
    await writeJson(file, {format: 'llapp', schemaVersion: 99});
    const config = await openAppConfig({file, log: mockLog()});
    onTestFinished(() => config.dispose());

    expect(config.isReadOnly).toBe(true);
    config.setLibraryLocation('mediaPath', join(await makeTempDir(), 'Media'));
    await config.flush();

    expect(await readJson(file)).toEqual({format: 'llapp', schemaVersion: 99});
  });

  it('keeps the import folder per app data file across UI edits and reopening', async () => {
    const file = await appJson();
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      future: {keep: true},
    });
    const config = await openAppConfig({file, log: mockLog()});
    const folder = join(await makeTempDir(), 'imports');
    config.change({mediaImportFolder: folder});
    config.change({mediaStrip: false});
    await config.flush();
    config.dispose();
    const reopened = await openAppConfig({file, log: mockLog()});
    const other = await openAppConfig({file: await appJson(), log: mockLog()});
    onTestFinished(() => {
      reopened.dispose();
      other.dispose();
    });
    expect(reopened.read()).toMatchObject({
      mediaImportFolder: folder,
      mediaStrip: false,
    });
    expect(other.read().mediaImportFolder).toBeUndefined();
    expect(await readJson(file)).toMatchObject({future: {keep: true}});
  });

  it('retains failed app.json writes and saves the newest configuration on retry', async () => {
    const file = await appJson();
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      uiZoomPercent: 100,
    });
    let locked = true;
    const appConfig = await openAppConfig({
      file,
      log: mockLog(),
      writeText: (path, text) =>
        locked
          ? Promise.resolve({
              ok: false,
              error: {file, message: 'EPERM: rename'},
            })
          : writeFileAtomically(path, text),
    });
    onTestFinished(() => appConfig.dispose());
    appConfig.setUiZoomPercent(110);
    expect(await appConfig.savePending()).toBe(false);
    expect(appConfig.uiZoomPercent).toBe(110);
    expect(await readJson(file)).toMatchObject({uiZoomPercent: 100});
    expect(await appConfig.savePending()).toBe(false);
    appConfig.setUiZoomPercent(120);
    expect(await appConfig.savePending()).toBe(false);
    locked = false;
    expect(await appConfig.savePending()).toBe(true);
    expect(await readJson(file)).toMatchObject({uiZoomPercent: 120});
  });
  it.each([
    [
      'a left width that is text',
      JSON.stringify({
        format: 'llapp',
        schemaVersion: 1,
        layout: {normal: {left: 'wide'}},
      }),
      'layout.normal.left',
    ],
  ])(
    'logs one warning with the file and the field for %s, and keeps it',
    async (_name, text, field) => {
      const file = await appJson();
      await writeFile(file, text);
      const log = mockLog();

      const appConfig = await openAppConfig({file, log});
      appConfig.change({mediaStrip: true});
      await appConfig.flush();

      expect(log.warn.mock.calls).toEqual([
        [BROKEN, expect.objectContaining({file, field})],
      ]);
      expect(log.error).not.toHaveBeenCalled();
      expect(appConfig.isBroken).toBe(true);
      expect(appConfig.read()).toEqual({mediaStrip: true});
      expect(await readFile(file, 'utf8')).toBe(text);
    },
  );

  it('still uses the location fields of a broken file', async () => {
    const file = await appJson();
    const songs = join(file, '..', 'Songs');
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      songsPath: songs,
      layout: {normal: {left: 'wide'}},
    });

    const appConfig = await openAppConfig({file, log: mockLog()});

    expect(appConfig.locationFields).toEqual({songsPath: songs});
    expect(appConfig.read()).toEqual({});
  });

  it('logs one warning for a file it cannot read, and never writes it', async () => {
    const file = await appJson();
    await mkdir(file);
    const log = mockLog();

    const appConfig = await openAppConfig({file, log});
    appConfig.change({mediaStrip: true});
    await appConfig.flush();

    expect(log.warn.mock.calls).toEqual([
      [BROKEN, expect.objectContaining({file, kind: 'read'})],
    ]);
    expect(log.error).not.toHaveBeenCalled();
  });
});

describe('openAppConfig', () => {
  it('keeps panel visibility, layout, service, zoom, and unknown fields through the single writer', async () => {
    const file = await appJson();
    const config = {
      format: 'llapp',
      schemaVersion: 1,
      future: {keep: true},
      layout: {normal: {left: 280, right: 480, extra: true}},
      mediaBrowser: {columns: 3, view: 'grid', future: {keep: true}},
    };
    await writeJson(file, config);
    const log = mockLog();
    const appConfig = await openAppConfig({file, log});
    const ui = new UiStateStore(appConfig);
    ui.setRememberedView({mediaStrip: false});
    ui.setLayout({sizeClass: 'normal', leftCollapsed: true});
    ui.setRememberedView({mediaBrowser: {view: 'list'}});
    ui.setRememberedView({mediaBrowser: {columns: 8}});
    appConfig.setLastServiceId(SUNDAY);
    appConfig.setUiZoomPercent(120);
    await appConfig.flush();
    expect(await readJson(file)).toEqual({
      ...config,
      mediaStrip: false,
      mediaBrowser: {...config.mediaBrowser, columns: 8, view: 'list'},
      lastServiceId: SUNDAY_ID,
      uiZoomPercent: 120,
      layout: {normal: {...config.layout.normal, leftCollapsed: true}},
    });
    const reopened = await openAppConfig({file, log});
    expect(new UiStateStore(reopened).state).toEqual(ui.state);
    reopened.dispose();
    appConfig.dispose();
  });
  it('reads the default zoom without a stored value and saves zoom with UI and service edits', async () => {
    const file = await appJson();
    const config = {
      format: 'llapp',
      schemaVersion: 1,
      layout: {normal: {left: 280}},
      future: {keep: true},
    };
    await writeJson(file, config);
    const appConfig = await openAppConfig({file, log: mockLog()});
    expect(appConfig.uiZoomPercent).toBe(100);

    appConfig.setUiZoomPercent(120);
    appConfig.change({mediaStrip: true});
    appConfig.setLastServiceId(SUNDAY);
    await appConfig.flush();

    expect(await readJson(file)).toEqual({
      ...config,
      uiZoomPercent: 120,
      mediaStrip: true,
      lastServiceId: SUNDAY_ID,
    });
    expect((await openAppConfig({file, log: mockLog()})).uiZoomPercent).toBe(
      120,
    );
  });

  it('defaults an invalid zoom without losing the other app fields', async () => {
    const file = await appJson();
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      uiZoomPercent: 155,
      mediaStrip: true,
    });
    const appConfig = await openAppConfig({file, log: mockLog()});
    expect(appConfig.uiZoomPercent).toBe(100);
    expect(appConfig.isBroken).toBe(false);
    expect(appConfig.read()).toEqual({mediaStrip: true});
  });

  it('keeps a broken file untouched while allowing zoom recovery in memory', async () => {
    const file = await appJson();
    await writeFile(file, 'broken');
    const appConfig = await openAppConfig({file, log: mockLog()});
    expect(appConfig.uiZoomPercent).toBe(100);
    appConfig.setUiZoomPercent(110);
    await appConfig.flush();
    expect(appConfig.uiZoomPercent).toBe(110);
    expect(await readFile(file, 'utf8')).toBe('broken');
  });

  it('shows a file from a newer version and never writes it (qa C19 g)', async () => {
    const file = await appJson();
    const newer = {
      format: 'llapp',
      schemaVersion: 99,
      layout: {normal: {left: 280}},
    };
    await writeJson(file, newer);
    const log = mockLog();

    const appConfig = await openAppConfig({file, log});
    appConfig.change({layout: {normal: {left: 300}}});
    await appConfig.flush();

    expect(log.warn.mock.calls).toEqual([[NEWER, {file}]]);
    expect(appConfig.read()).toEqual({layout: {normal: {left: 300}}});
    expect(await readJson(file)).toEqual(newer);
  });

  it('starts empty without a file, and the first change creates it (qa C20)', async () => {
    const file = join(await makeTempDir(), 'not-yet', 'app.json');
    const log = mockLog();

    const appConfig = await openAppConfig({file, log});
    expect(appConfig.read()).toEqual({});
    appConfig.change({layout: {normal: {left: 280}}});
    await appConfig.flush();

    expect(log.warn).not.toHaveBeenCalled();
    expect(await readJson(file)).toEqual({
      format: 'llapp',
      schemaVersion: 1,
      layout: {normal: {left: 280}},
    });
  });

  it('keeps a UI change and a last service change made in a row, and unknown fields', async () => {
    const file = await appJson();
    await writeJson(file, {
      format: 'llapp',
      schemaVersion: 1,
      dataRoot: '',
      theme: 'dark',
      layout: {normal: {left: 280, extra: 1}},
    });

    const appConfig = await openAppConfig({file, log: mockLog()});
    appConfig.change({mediaStrip: true});
    appConfig.setLastServiceId(SUNDAY);
    await appConfig.flush();

    expect(await readJson(file)).toEqual({
      format: 'llapp',
      schemaVersion: 1,
      dataRoot: '',
      theme: 'dark',
      layout: {normal: {left: 280, extra: 1}},
      mediaStrip: true,
      lastServiceId: SUNDAY_ID,
    });
    expect(appConfig.lastServiceId).toBe(SUNDAY_ID);
  });

  it('saves a burst of changes once, with the last value', async () => {
    const file = await appJson();
    const writeText = vi.fn(
      async (target: string, text: string): Promise<WriteResult> => {
        await writeFile(target, text);
        return {ok: true, value: undefined};
      },
    );

    const appConfig = await openAppConfig({file, log: mockLog(), writeText});
    for (const left of [200, 240, 280]) {
      appConfig.change({layout: {normal: {left}}});
    }
    await appConfig.flush();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(await readJson(file)).toMatchObject({layout: {normal: {left: 280}}});
  });
});
