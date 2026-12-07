import {BrowserWindow, type BrowserWindowConstructorOptions} from 'electron';
import {beforeEach, expect, it, vi} from 'vitest';
import {windowEndpoints as endpoints} from '@contracts/ipc/window';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {registerYoutubeTemplateHelp} from '@main/windows/youtubeTemplateHelp';

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);

const {created, MockWindow} = await vi.hoisted(async () => {
  const {EventEmitter} = await import('node:events');
  const created: MockWindow[] = [];
  class MockWindow extends EventEmitter {
    readonly webContents = Object.assign(new EventEmitter(), {
      id: created.length + 1,
    });
    readonly removeMenu = vi.fn();
    readonly getBounds = () => ({x: 20, y: 40, width: 900, height: 700});
    readonly getNormalBounds = this.getBounds;
    readonly isDestroyed = () => false;
    readonly isMinimized = () => true;
    readonly restore = vi.fn();
    readonly show = vi.fn();
    readonly focus = vi.fn();
    readonly destroy = vi.fn(() => this.emit('closed'));
    constructor(readonly options: BrowserWindowConstructorOptions = {}) {
      super();
      created.push(this);
    }
  }
  return {created, MockWindow};
});

vi.mock('electron', () => ({
  BrowserWindow: MockWindow,
  ipcMain: ipc.ipcMain,
  screen: {
    getDisplayMatching: () => ({
      workArea: {x: 0, y: 0, width: 1280, height: 720},
    }),
  },
}));
vi.mock('@main/base/renderers/page', () => ({
  blockNavigation: vi.fn(),
  startLoading: vi.fn(async () => undefined),
}));
vi.mock('@main/base/renderers/consoleErrors', () => ({
  logConsoleErrors: () => vi.fn(),
}));

beforeEach(() => {
  created.length = 0;
  ipc.reset();
});

function setup(mode: 'offscreen' | 'normal' = 'normal') {
  const control = new BrowserWindow();
  const settings = new BrowserWindow();
  const remember = vi.fn();
  const help = registerYoutubeTemplateHelp({
    control,
    settingsContents: () => settings.webContents,
    config: {
      youtubeTemplateHelpWindow: {
        x: 1200,
        y: 0,
        width: 680,
        height: 800,
        maximized: false,
      },
      setYoutubeTemplateHelpWindow: remember,
    },
    zoom: {attachControl: vi.fn()},
    log: recordingLogger(),
    mode,
  });
  return {control, settings, help, remember};
}

it('shares one non-modal window between Preferences and Show and reopens after closing', () => {
  const {control, settings, help, remember} = setup();
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, settings.webContents);
  const win = created.at(-1);
  expect(win?.options).toMatchObject({
    show: false,
    frame: false,
    x: 600,
    width: 680,
    height: 720,
  });
  expect(win?.options.modal).toBeUndefined();
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, control.webContents);
  expect(created).toHaveLength(3);
  expect(win?.show).not.toHaveBeenCalled();
  ipc.send(endpoints.youtubeTemplateHelpReady, undefined, win?.webContents);
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, control.webContents);
  expect(win?.restore).toHaveBeenCalledTimes(2);
  expect(win?.focus).toHaveBeenCalledTimes(2);
  win?.emit('move');
  expect(remember).toHaveBeenCalledWith({
    ...win?.getNormalBounds(),
    maximized: false,
  });
  win?.destroy();
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, settings.webContents);
  expect(created).toHaveLength(4);
  const replacement = created.at(-1);
  help.dispose();
  expect(replacement?.destroy).toHaveBeenCalledOnce();
  expect(ipc.open()).toBe(0);
});

it('ignores unrelated open and ready signals and never shows an offscreen window', () => {
  const {control, help, remember} = setup('offscreen');
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, {id: 99});
  expect(created).toHaveLength(2);
  ipc.send(endpoints.openYoutubeTemplateHelp, undefined, control.webContents);
  const win = created.at(-1);
  ipc.send(endpoints.youtubeTemplateHelpReady, undefined, control.webContents);
  ipc.send(endpoints.youtubeTemplateHelpReady, undefined, win?.webContents);
  win?.emit('resize');
  expect(win?.show).not.toHaveBeenCalled();
  expect(win?.focus).not.toHaveBeenCalled();
  expect(remember).not.toHaveBeenCalled();
  help.dispose();
});
