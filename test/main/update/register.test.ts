import {describe, expect, it, vi, afterEach} from 'vitest';
import {updateEndpoints} from '@contracts/ipc/update';
import {registerUpdates, updatesAllowed} from '@main/update/register';
import {LiveStore} from '@main/live/store';
import {recordingLogger} from '@fixtures/main/displays/testing';

const fake = vi.hoisted(() => ({
  updater: {
    check: vi.fn<() => Promise<string | null>>(),
    download: vi.fn<() => Promise<void>>(),
    install: vi.fn(),
    dispose: vi.fn(),
  },
  create: vi.fn(),
}));
const ipc = await vi.hoisted(async () =>
  (await import('@fixtures/main/base/mockIpcMain')).mockIpcMain(),
);
vi.mock('electron', () => ({ipcMain: ipc.ipcMain}));
vi.mock('@main/update/electronUpdater', () => ({
  createUpdater: () => {
    fake.create();
    return fake.updater;
  },
}));
afterEach(() => {
  vi.clearAllMocks();
  ipc.reset();
});

function setup(enabled = true) {
  let ready: (value: boolean) => void = () => undefined;
  const promise = new Promise<boolean>(resolve => {
    ready = resolve;
  });
  fake.updater.check.mockResolvedValue(null);
  const contents = {
    id: 1,
    mainFrame: {},
    isDestroyed: () => false,
    send: vi.fn(),
  };
  let closed = false;
  const control = {
    get webContents() {
      return closed ? null : contents;
    },
  };
  const shutdown = {
    quitForUpdate: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
  };
  const settings = {...contents, id: 2, mainFrame: {}};
  const stop = registerUpdates({
    settingsContents: () => settings,
    prepareRestart: () => Promise.resolve(true),
    cancelRestart: () => Promise.resolve(),
    savePending: () => Promise.resolve(true),
    verifyClean: () => Promise.resolve(true),
    resumeAfterCancelledInstall: vi.fn(),
    control,
    shutdown,
    ready: promise,
    enabled,
    version: '1.0.0',
    log: recordingLogger(),
    store: new LiveStore(),
  });
  return {
    ready,
    settings,
    stop,
    contents,
    shutdown,
    close: () => {
      closed = true;
    },
  };
}

describe('update registration', () => {
  it.each([
    {packaged: false, platform: 'win32', testing: false, expected: false},
    {packaged: true, platform: 'darwin', testing: false, expected: false},
    {packaged: true, platform: 'win32', testing: true, expected: false},
    {packaged: true, platform: 'win32', testing: false, expected: true},
  ])(
    'gates packaged=$packaged platform=$platform test=$testing',
    ({expected, ...options}) => {
      expect(updatesAllowed(options)).toBe(expected);
    },
  );
  it('waits for launch readiness, then checks once and removes its handlers', async () => {
    const {ready, stop} = setup();
    expect(fake.updater.check).not.toHaveBeenCalled();
    ready(true);
    await vi.waitFor(() => expect(fake.updater.check).toHaveBeenCalledOnce());
    stop();
    expect(ipc.open()).toBe(0);
    expect(fake.updater.dispose).toHaveBeenCalledOnce();
  });
  it('never constructs the network adapter in dev or test mode', async () => {
    const {ready, stop, contents} = setup(false);
    ready(true);
    ipc.send(updateEndpoints.check, undefined, contents);
    await Promise.resolve();
    expect(fake.create).not.toHaveBeenCalled();
    expect(fake.updater.check).not.toHaveBeenCalled();
    stop();
  });
  it('does not launch after cancelled readiness or disposed registration', async () => {
    const first = setup();
    first.ready(false);
    first.stop();
    const second = setup();
    second.stop();
    second.ready(true);
    await Promise.resolve();
    expect(fake.updater.check).not.toHaveBeenCalled();
  });
  it('allows only the check command from the settings main frame', () => {
    const {settings, stop} = setup();
    try {
      ipc.send(updateEndpoints.check, undefined, settings);
      expect(fake.updater.check).toHaveBeenCalledOnce();
      expect(() =>
        ipc.answer(updateEndpoints.get, undefined, settings),
      ).toThrow();
      ipc.send(updateEndpoints.act, {revision: 0, action: 'install'}, settings);
      expect(fake.updater.install).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it('rejects another window, a frame inside the page, and malformed actions', () => {
    const {stop, contents} = setup();
    const install = {revision: 0, action: 'install'};
    const frame = {sender: contents, senderFrame: {}};
    ipc.send(updateEndpoints.check, undefined, {id: 3});
    ipc.send(updateEndpoints.act, install, {id: 3});
    ipc.send(updateEndpoints.act, {...install, action: 'erase'}, contents);
    expect(() => ipc.answer(updateEndpoints.get, undefined, {id: 3})).toThrow();
    expect(() =>
      ipc.handlers.get(updateEndpoints.get.channel)?.(frame),
    ).toThrow();
    expect(fake.updater.check).not.toHaveBeenCalled();
    expect(fake.updater.install).not.toHaveBeenCalled();
    expect(contents.send).not.toHaveBeenCalled();
    stop();
  });

  it('drops state pushes and rejects late IPC after the control window closes', async () => {
    const {ready, stop, contents, close} = setup();
    try {
      close();
      ready(true);
      await vi.waitFor(() => expect(fake.updater.check).toHaveBeenCalledOnce());
      expect(contents.send).not.toHaveBeenCalled();
      expect(() =>
        ipc.answer(updateEndpoints.get, undefined, contents),
      ).toThrow('Only the control window may ask about updates');
    } finally {
      stop();
    }
  });
});
