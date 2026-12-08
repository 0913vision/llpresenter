import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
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

const CONTROL = {id: 1};
const ENDPOINT = youtubeEndpoints.openTemplateHelp;
const PAGE = /^http:\/\/127\.0\.0\.1:\d+\/youtube-templates\.html$/;
let root: string;
let closers: Array<() => void>;

beforeEach(async () => {
  ipc.reset();
  closers = [];
  root = await mkdtemp(join(tmpdir(), 'llp-help-'));
  app.isPackaged = false;
  app.getAppPath.mockReset().mockReturnValue(join(root, 'dev'));
  openExternal.mockReset().mockResolvedValue(undefined);
  for (const [folder, text] of [
    [join(root, 'dev', 'resources'), '<h1>dev page</h1>'],
    [join(root, 'installed', 'resources'), '<h1>installed page</h1>'],
  ] as const) {
    await mkdir(join(folder, 'help'), {recursive: true});
    await writeFile(join(folder, 'help', 'youtube-templates.html'), text);
  }
});

afterEach(async () => {
  for (const close of closers) close();
  await rm(root, {recursive: true, force: true});
});

function setup(mode: 'normal' | 'offscreen' = 'normal') {
  const log = recordingLogger();
  const host = new IpcHost(log);
  const close = registerTemplateHelp(host, {
    allowed: ({contents, isMainFrame}) =>
      isMainFrame && contents.id === CONTROL.id,
    mode,
    log,
  });
  closers.push(close);
  return {host, log, close};
}

async function openedUrl(log: ReturnType<typeof recordingLogger>) {
  await vi.waitFor(() => expect(log.messages('info')).toHaveLength(1));
  const [line] = log.messages('info');
  return String(line).replace('Opened the template help: ', '');
}

it.each([
  ['development', false, '<h1>dev page</h1>'],
  ['packaged', true, '<h1>installed page</h1>'],
])(
  'serves the shipped page over loopback http in the %s layout and opens that address',
  async (_name, packaged, text) => {
    app.isPackaged = packaged;
    const restore = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      value: join(root, 'installed', 'resources'),
    });
    try {
      const {log} = setup();
      ipc.send(ENDPOINT, 'https://example.invalid', CONTROL);
      const url = await openedUrl(log);

      expect(url).toMatch(PAGE);
      expect(openExternal).toHaveBeenCalledExactlyOnceWith(url);
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(
        'text/html; charset=utf-8',
      );
      expect(await response.text()).toBe(text);
    } finally {
      if (restore) Object.defineProperty(process, 'resourcesPath', restore);
      else Reflect.deleteProperty(process, 'resourcesPath');
    }
  },
);

it('serves only the help page', async () => {
  const {log} = setup('offscreen');
  ipc.send(ENDPOINT, undefined, CONTROL);
  const url = await openedUrl(log);
  const origin = new URL(url).origin;

  for (const path of [
    '/',
    '/help/youtube-templates.html',
    '/../package.json',
  ]) {
    expect((await fetch(`${origin}${path}`)).status).toBe(404);
  }
  expect((await fetch(url, {method: 'POST'})).status).toBe(404);
});

it('logs the address without opening a browser in test mode, and reuses the server', async () => {
  const {log} = setup('offscreen');
  ipc.send(ENDPOINT, undefined, CONTROL);
  const first = await openedUrl(log);
  ipc.send(ENDPOINT, undefined, CONTROL);
  await vi.waitFor(() => expect(log.messages('info')).toHaveLength(2));

  expect(openExternal).not.toHaveBeenCalled();
  expect(log.messages('info')).toEqual([
    `Opened the template help: ${first}`,
    `Opened the template help: ${first}`,
  ]);
});

it('ignores requests from unrelated windows and stops serving on shutdown', async () => {
  const {host, log, close} = setup('offscreen');
  ipc.send(ENDPOINT, undefined, {id: 2});
  expect(log.entries).toEqual([]);

  ipc.send(ENDPOINT, undefined, CONTROL);
  const url = await openedUrl(log);
  close();
  host.close();
  ipc.send(ENDPOINT, undefined, CONTROL);

  await expect(fetch(url)).rejects.toThrow();
  expect(log.messages('info')).toHaveLength(1);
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
