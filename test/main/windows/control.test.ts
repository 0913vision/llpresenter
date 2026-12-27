import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {createControlWindow} from '@main/windows/control';
import {appIconPath} from '@main/base/renderers/appIcon';
import {loadPage} from '@main/base/renderers/page';
import {CRASH_LIMIT, CRASH_PERIOD_MS} from '@main/base/renderers/restartBudget';
import {audioMutedByDefault} from '@main/base/renderers/audioPolicy';
import {windowEndpoints} from '@contracts/ipc/window';
import {launchEndpoints} from '@contracts/ipc/launch';

const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);
const electron = await vi.hoisted(async () => {
  const {EventEmitter} = await import('node:events');
  class MockBrowserWindow extends EventEmitter {
    readonly webContents = Object.assign(new EventEmitter(), {
      id: 1,
      setAudioMuted: vi.fn(),
      isDestroyed: vi.fn(() => false),
      send: vi.fn(),
      mainFrame: {},
    });
    readonly maximize = vi.fn();
    readonly show = vi.fn();
    readonly removeMenu = vi.fn();
    readonly isDestroyed = vi.fn(() => false);

    constructor(readonly options: unknown) {
      super();
      created.push(this);
    }
  }
  const created: MockBrowserWindow[] = [];
  return {
    MockBrowserWindow,
    created,
    app: {isPackaged: false},
  };
});

vi.mock('electron', () => ({
  BrowserWindow: electron.MockBrowserWindow,
  ipcMain: ipc.ipcMain,
  app: electron.app,
  screen: {
    getPrimaryDisplay: () => ({workAreaSize: {width: 1920, height: 1080}}),
  },
}));
vi.mock('@main/base/renderers/audioPolicy', () => ({
  audioMutedByDefault: vi.fn(() => true),
}));
vi.mock('@main/base/renderers/page', () => ({
  loadPage: vi.fn(),
  blockNavigation: vi.fn(),
}));

function lastWindow(): InstanceType<typeof electron.MockBrowserWindow> {
  const win = electron.created.at(-1);
  if (win === undefined) throw new Error('no control window was created');
  return win;
}

beforeEach(() => {
  electron.created.length = 0;
  electron.app.isPackaged = false;
});
afterEach(() => {
  for (const win of electron.created) win.emit('closed');
  ipc.reset();
  vi.unstubAllEnvs();
});

describe('createControlWindow', () => {
  it('mutes, strips the menu, and attaches zoom before loading an offscreen window that never shows', () => {
    const zoom = {attachControl: vi.fn()};
    createControlWindow(recordingLogger(), 'offscreen', zoom);
    const win = lastWindow();
    expect(win.webContents.setAudioMuted).toHaveBeenCalledExactlyOnceWith(true);
    expect(
      win.webContents.setAudioMuted.mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(loadPage).mock.invocationCallOrder.at(-1) ?? Infinity,
    );
    expect(win.removeMenu).toHaveBeenCalledOnce();
    expect(win.removeMenu.mock.invocationCallOrder[0]).toBeLessThan(
      zoom.attachControl.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(zoom.attachControl).toHaveBeenCalledWith(win.webContents);
    expect(zoom.attachControl.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(loadPage).mock.invocationCallOrder.at(-1) ?? Infinity,
    );
    expect(win.options).toMatchObject({
      show: false,
      skipTaskbar: true,
      icon: appIconPath,
      webPreferences: {offscreen: {useSharedTexture: true}},
    });
    win.emit('ready-to-show');
    expect(win.show).not.toHaveBeenCalled();
    expect(win.webContents.send).not.toHaveBeenCalled();
    expect(win.maximize).not.toHaveBeenCalled();
  });

  it('shows the normal window only after paint, control data and outputs are ready', async () => {
    let finish: (ready: boolean) => void = () => undefined;
    const outputs = new Promise<boolean>(resolve => {
      finish = resolve;
    });
    createControlWindow(recordingLogger(), 'normal', {
      attachControl: vi.fn(),
      outputsReady: outputs,
    });
    const win = lastWindow();
    expect(win.options).not.toHaveProperty('webPreferences.offscreen');
    win.emit('ready-to-show');
    expect(win.show).not.toHaveBeenCalled();
    ipc.send(launchEndpoints.ready, undefined, {id: -1});
    expect(win.show).not.toHaveBeenCalled();
    ipc.send(launchEndpoints.ready, undefined, win.webContents);
    expect(win.show).not.toHaveBeenCalled();
    finish(true);
    await Promise.resolve();
    expect(win.maximize).toHaveBeenCalledOnce();
    expect(win.show).toHaveBeenCalledOnce();
    expect(win.webContents.send).not.toHaveBeenCalled();
    win.emit('show');
    expect(win.webContents.send).toHaveBeenCalledExactlyOnceWith(
      windowEndpoints.shown.channel,
      true,
    );
  });

  it('opens without maximizing when startup maximization is disabled', async () => {
    createControlWindow(recordingLogger(), 'normal', {
      attachControl: vi.fn(),
      startMaximized: false,
    });
    const win = lastWindow();
    win.emit('ready-to-show');
    ipc.send(launchEndpoints.ready, undefined, win.webContents);
    await Promise.resolve();
    expect(win.show).toHaveBeenCalledOnce();
    expect(win.maximize).not.toHaveBeenCalled();
  });

  it('eventually shows a painted window if startup readiness does not arrive', () => {
    vi.useFakeTimers();
    createControlWindow(recordingLogger(), 'normal', {attachControl: vi.fn()});
    const win = lastWindow();
    win.emit('ready-to-show');
    vi.advanceTimersByTime(15000);
    expect(win.show).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it('follows the sound policy in a normal window and always mutes an offscreen one', () => {
    vi.mocked(audioMutedByDefault).mockReturnValue(false);
    createControlWindow(recordingLogger(), 'normal', {attachControl: vi.fn()});
    expect(lastWindow().webContents.setAudioMuted).toHaveBeenCalledWith(false);
    expect(audioMutedByDefault).toHaveBeenLastCalledWith(process.env, false);

    createControlWindow(recordingLogger(), 'offscreen', {
      attachControl: vi.fn(),
    });
    expect(lastWindow().webContents.setAudioMuted).toHaveBeenCalledWith(true);
    vi.mocked(audioMutedByDefault).mockReturnValue(true);
  });

  describe('when its render process goes away', () => {
    function crash(reason: string, destroyed = false) {
      const log = recordingLogger();
      createControlWindow(log, 'normal', {attachControl: vi.fn()});
      const win = lastWindow();
      win.isDestroyed.mockReturnValue(destroyed);
      vi.mocked(loadPage).mockClear();
      win.webContents.emit('render-process-gone', {}, {reason});
      return {log, win};
    }

    it('reloads the control page and logs the reason', () => {
      const {log, win} = crash('crashed');
      expect(loadPage).toHaveBeenCalledExactlyOnceWith(
        win,
        {name: 'index'},
        log,
      );
      expect(log.messages('error')).toEqual(['control window process gone']);
    });

    it('logs but does not reload after a clean exit', () => {
      const {log} = crash('clean-exit');
      expect(loadPage).not.toHaveBeenCalled();
      expect(log.messages('error')).toEqual(['control window process gone']);
    });

    it('does not reload a window that is already destroyed', () => {
      crash('crashed', true);
      expect(loadPage).not.toHaveBeenCalled();
    });
    it('stops loading after the crash limit within the period, says so, and starts counting again later', () => {
      const log = recordingLogger();
      createControlWindow(log, 'normal', {attachControl: vi.fn()});
      const win = lastWindow();
      vi.useFakeTimers();
      vi.mocked(loadPage).mockClear();
      for (let crash = 0; crash < CRASH_LIMIT + 2; crash++) {
        win.webContents.emit('render-process-gone', {}, {reason: 'crashed'});
      }
      expect(loadPage).toHaveBeenCalledTimes(CRASH_LIMIT - 1);
      expect(log.messages('error')).toContain(
        'control window keeps crashing; not loading it again',
      );

      vi.advanceTimersByTime(CRASH_PERIOD_MS);
      win.webContents.emit('render-process-gone', {}, {reason: 'crashed'});
      expect(loadPage).toHaveBeenCalledTimes(CRASH_LIMIT);
      vi.useRealTimers();
    });

    it('touches nothing on the window but its page', () => {
      const {win} = crash('crashed');
      expect(win.maximize).not.toHaveBeenCalled();
      expect(win.show).not.toHaveBeenCalled();
      expect(loadPage).toHaveBeenCalledOnce();
    });
  });
});
