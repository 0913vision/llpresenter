import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {beforeEach, expect, it, vi} from 'vitest';
import {youtubeEndpoints} from '@contracts/ipc/youtube';
import {IpcHost} from '@main/base/ipcHost';
import {registerTemplateHelp} from '@main/youtube/openTemplateHelp';
import {recordingLogger} from '@fixtures/main/displays/testing';

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);
const {app, openExternal} = vi.hoisted(() => ({
  app: {isPackaged: false, getAppPath: vi.fn<() => string>()},
  openExternal: vi.fn<(url: string) => Promise<void>>(),
}));
vi.mock('electron', () => ({app, shell: {openExternal}, ipcMain: ipc.ipcMain}));

const DEV_ROOT = resolve('LoveLight Presenter #dev');
const INSTALL_RESOURCES = resolve(
  'LoveLight Presenter #installed',
  'resources',
);
const CONTROL = {id: 1};
const ENDPOINT = youtubeEndpoints.openTemplateHelp;

beforeEach(() => {
  ipc.reset();
  app.isPackaged = false;
  app.getAppPath.mockReset().mockReturnValue(DEV_ROOT);
  openExternal.mockReset().mockResolvedValue(undefined);
});

function setup(mode: 'normal' | 'offscreen' = 'normal') {
  const log = recordingLogger();
  const host = new IpcHost(log);
  registerTemplateHelp(host, {
    allowed: ({contents, isMainFrame}) =>
      isMainFrame && contents.id === CONTROL.id,
    mode,
    log,
  });
  return {host, log};
}

it.each([
  ['development', false, join(DEV_ROOT, 'resources')],
  ['packaged', true, INSTALL_RESOURCES],
])('opens the shipped file in the %s layout', async (_name, packaged, root) => {
  app.isPackaged = packaged;
  const restore = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: INSTALL_RESOURCES,
  });
  try {
    const {log} = setup();
    const url = pathToFileURL(
      join(root, 'help', 'youtube-templates.html'),
    ).href;

    ipc.send(ENDPOINT, 'https://example.invalid', CONTROL);

    expect(openExternal).toHaveBeenCalledExactlyOnceWith(url);
    expect(log.messages('info')).toEqual([]);
    await Promise.resolve();
    expect(log.messages('info')).toEqual([`Opened the template help: ${url}`]);
  } finally {
    if (restore) Object.defineProperty(process, 'resourcesPath', restore);
    else Reflect.deleteProperty(process, 'resourcesPath');
  }
});

it('logs the fixed file URL without opening a browser in test mode', () => {
  const {log} = setup('offscreen');
  const url = pathToFileURL(
    join(DEV_ROOT, 'resources', 'help', 'youtube-templates.html'),
  ).href;

  ipc.send(ENDPOINT, undefined, CONTROL);

  expect(openExternal).not.toHaveBeenCalled();
  expect(log.messages('info')).toEqual([`Opened the template help: ${url}`]);
});

it('ignores requests from unrelated windows and stops on shutdown', () => {
  const {host, log} = setup();
  ipc.send(ENDPOINT, undefined, {id: 2});
  host.close();
  ipc.send(ENDPOINT, undefined, CONTROL);

  expect(openExternal).not.toHaveBeenCalled();
  expect(log.entries).toEqual([]);
});

it('logs a browser launch failure without reporting success', async () => {
  const {log} = setup();
  const error = new Error('Browser unavailable');
  openExternal.mockRejectedValue(error);

  ipc.send(ENDPOINT, undefined, CONTROL);
  await vi.waitFor(() => expect(log.messages('warn')).toHaveLength(1));

  expect(log.entries).toEqual([
    {level: 'warn', message: 'Could not open the template help', detail: error},
  ]);
});
