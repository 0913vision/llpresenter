import {afterEach, expect, it, vi} from 'vitest';
import type {HostMessage} from '@core/schema/plugins/messages';
import {PluginSupervisor} from '@main/plugins/supervisor';
import type {PluginProcess} from '@main/plugins/process';
import type {PluginFolder} from '@main/plugins/scan';
import type {OpenPluginWindow} from '@main/plugins/controlWindow';

const clock: PluginFolder = {
  name: 'clock',
  folder: 'plugins/clock',
  main: 'plugins/clock/index.js',
  manifest: {
    id: 'clock',
    name: 'Clock',
    version: '1',
    api: 2,
    main: 'index.js',
    ui: {page: 'index.html', width: 400, height: 300},
  },
};
const message = {llp: 2, data: 'echo'} as const;
const timer: PluginFolder = {
  ...clock,
  name: 'timer',
  folder: 'plugins/timer',
  main: 'plugins/timer/index.js',
  manifest: {
    id: 'timer',
    name: 'Timer',
    version: '1',
    api: 2,
    main: 'index.js',
    ui: {page: 'index.html', width: 400, height: 300},
  },
};

class Child implements PluginProcess {
  private hooks?: Parameters<PluginProcess['watch']>[0];
  readonly sent: HostMessage[] = [];
  readonly kill = vi.fn();
  postMessage(message: HostMessage): void {
    this.sent.push(message);
  }
  watch(hooks: Parameters<PluginProcess['watch']>[0]): void {
    this.hooks = hooks;
  }
  message(value: unknown): void {
    this.hooks?.message(value);
  }
  exit(): void {
    this.hooks?.exit();
  }
}

function setup(enabled = true) {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'performance']});
  const launch = Promise.withResolvers<boolean>();
  const children: Child[] = [];
  const log = {warn: vi.fn(), info: vi.fn(), error: vi.fn()};
  const secrets = {
    get: vi.fn(async () => 'test-secret'),
    set: vi.fn(async () => undefined),
    delete: vi.fn(async () => undefined),
  };
  const deliver = vi.fn();
  const folders = [clock];
  const focusWindow = vi.fn<(key: number) => void>();
  const closeWindow = vi.fn<(key: number) => void>();
  const openWindow = vi.fn(
    ({key, closed}: Parameters<OpenPluginWindow>[0]) => ({
      focus: () => focusWindow(key),
      close: () => {
        closeWindow(key);
        closed();
      },
    }),
  );
  const supervisor = new PluginSupervisor({
    ready: launch.promise,
    scan: async () => folders,
    data: () => ({
      folder: 'plugin-data/clock',
      enabled: async () => enabled,
      setEnabled: async value => {
        enabled = value;
      },
      prepare: async () => undefined,
      secrets,
    }),
    start: () => {
      const child = new Child();
      children.push(child);
      return child;
    },
    appVersion: '1',
    changed: vi.fn(),
    deliver,
    openWindow,
    openFolder: async () => undefined,
    log,
  });
  async function start() {
    launch.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
  }
  async function stop() {
    const quitting = supervisor[Symbol.asyncDispose]();
    children.at(-1)?.message({kind: 'stopped'});
    await quitting;
  }
  return {
    supervisor,
    children,
    log,
    folders,
    secrets,
    deliver,
    openWindow,
    focusWindow,
    closeWindow,
    start,
    stop,
  };
}

afterEach(() => vi.useRealTimers());

it('waits for launch, times out activation and restarts only on request', async () => {
  const {supervisor, children, log, start, stop} = setup();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(children).toHaveLength(0);
  await start();
  expect(children[0]?.sent[0]).toMatchObject({kind: 'start', api: 2});
  expect(supervisor.state(true).entries[0]?.status).toBe('starting');
  await vi.advanceTimersByTimeAsync(9_999);
  expect(children[0]?.kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(children[0]?.kill).toHaveBeenCalledOnce();
  expect(supervisor.state(true).entries[0]).toMatchObject({
    status: 'problem',
    reason: '플러그인을 시작하지 못했습니다. 시작 시간이 초과되었습니다.',
  });
  expect(log.warn).toHaveBeenCalledTimes(1);
  await supervisor.command({kind: 'refresh'});
  expect(children).toHaveLength(1);
  await supervisor.command({kind: 'restart', key: 1});
  expect(children).toHaveLength(2);
  children[1]?.message({kind: 'ready'});
  expect(supervisor.state(true).entries[0]?.status).toBe('on');
  children[1]?.exit();
  expect(supervisor.state(true).entries[0]).toMatchObject({
    status: 'problem',
    reason:
      '플러그인 실행을 계속하지 못했습니다. 플러그인 프로세스가 종료되었습니다.',
  });
  expect(children[1]?.kill).not.toHaveBeenCalled();
  await stop();
});

it('starts new plugins off and closes and deactivates a removed plugin', async () => {
  const {supervisor, start, folders, children, closeWindow, stop} =
    setup(false);
  await start();
  expect(supervisor.state(true).entries[0]?.status).toBe('off');
  expect(children).toHaveLength(0);
  expect(
    (await supervisor.command({kind: 'open', key: 1})).error,
  ).toBeDefined();
  await supervisor.command({kind: 'enable', key: 1, enabled: true});
  const child = children[0];
  child?.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  await supervisor.command({kind: 'frame-ready', session: 1});
  folders.length = 0;
  const refreshing = supervisor.command({kind: 'refresh'});
  await vi.advanceTimersByTimeAsync(0);
  expect(closeWindow).toHaveBeenCalledExactlyOnceWith(1);
  expect(child?.sent.map(value => value.kind)).toEqual([
    'start',
    'open',
    'close',
    'stop',
  ]);
  expect(child?.kill).not.toHaveBeenCalled();
  child?.message({kind: 'stopped'});
  await refreshing;
  expect(child?.kill).toHaveBeenCalledOnce();
  expect(supervisor.state(true)).toEqual({entries: [], panel: null});
  await stop();
});

it('relays both ways only for the current frame and rate-limits the relay', async () => {
  const {supervisor, children, log, deliver, start, stop} = setup();
  await start();
  const child = children[0];
  child?.message({kind: 'ready'});
  child?.message({kind: 'ui', message});
  expect(deliver).not.toHaveBeenCalled();
  await supervisor.command({kind: 'open', key: 1});
  expect(supervisor.state(false).panel).toBeNull();
  expect(
    (await supervisor.command({kind: 'ui', session: 2, message})).error,
  ).toBeDefined();
  await supervisor.command({kind: 'frame-ready', session: 1});
  expect(child?.sent.at(-1)).toEqual({kind: 'open'});
  for (let index = 0; index < 51; index++) {
    await supervisor.command({kind: 'ui', session: 1, message});
  }
  expect(child?.sent.filter(value => value.kind === 'ui')).toHaveLength(50);
  await vi.advanceTimersByTimeAsync(1000);
  child?.message({kind: 'ui', message: {llp: 2, data: 'a'.repeat(64 * 1024)}});
  expect(deliver).not.toHaveBeenCalled();
  for (let index = 0; index < 51; index++) {
    child?.message({kind: 'ui', message});
  }
  expect(deliver).toHaveBeenCalledTimes(50);
  expect(deliver).toHaveBeenLastCalledWith(1, {session: 1, message});
  expect(log.warn).toHaveBeenCalledWith('Dropped plugin message', {
    id: 'clock',
    reason: 'UI message rate exceeded',
  });
  expect(log.warn).toHaveBeenCalledWith('Dropped plugin message', {
    id: 'clock',
    reason: 'invalid message shape',
  });
  await stop();
});

it('runs a plugin without a page but refuses to open a window for it', async () => {
  const {folders, supervisor, children, openWindow, start, stop} = setup();
  folders[0] = {
    ...clock,
    manifest: {
      id: 'clock',
      name: 'Clock',
      version: '1',
      api: 2,
      main: 'index.js',
    },
  };
  await start();
  children[0]?.message({kind: 'ready'});
  expect(supervisor.state(true).entries[0]?.status).toBe('on');
  expect(
    (await supervisor.command({kind: 'open', key: 1})).error,
  ).toBeDefined();
  expect(openWindow).not.toHaveBeenCalled();
  await stop();
});

it('focuses an existing window, rejects another window session, and closes every open window on quit', async () => {
  const {
    supervisor,
    folders,
    children,
    openWindow,
    focusWindow,
    closeWindow,
    start,
  } = setup();
  folders.push(timer);
  await start();
  for (const child of children) child.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  await supervisor.command({kind: 'open', key: 2});
  await supervisor.command({kind: 'open', key: 1});
  expect(openWindow).toHaveBeenCalledTimes(2);
  expect(focusWindow).toHaveBeenCalledExactlyOnceWith(1);
  expect(supervisor.state(true).panels).toEqual([
    {key: 2, session: 2},
    {key: 1, session: 1},
  ]);
  expect(supervisor.windowState(1).entries.map(entry => entry.id)).toEqual([
    'clock',
  ]);
  expect(
    (await supervisor.windowCommand(1, {kind: 'frame-ready', session: 2}))
      .error,
  ).toBeDefined();
  expect(
    await supervisor.windowCommand(2, {kind: 'frame-ready', session: 2}),
  ).toEqual({});
  expect(
    (await supervisor.windowCommand(1, {kind: 'close', key: 2})).error,
  ).toBeDefined();
  const quitting = supervisor[Symbol.asyncDispose]();
  expect(closeWindow.mock.calls).toEqual([[1], [2]]);
  expect(supervisor.state(true).panels).toBeUndefined();
  for (const child of children) child.message({kind: 'stopped'});
  await quitting;
});

it('closes a disabled plugin window and removes a window closed by its owner', async () => {
  const {supervisor, children, openWindow, closeWindow, start, stop} = setup();
  await start();
  children[0]?.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  openWindow.mock.calls[0]?.[0].closed();
  expect(supervisor.state(true).panel).toBeNull();
  await supervisor.command({kind: 'open', key: 1});
  const disabling = supervisor.command({
    kind: 'enable',
    key: 1,
    enabled: false,
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(closeWindow).toHaveBeenCalledExactlyOnceWith(1);
  children[0]?.message({kind: 'stopped'});
  await disabling;
  expect(supervisor.state(true).panel).toBeNull();
  await stop();
});

it('reloads the frame with a fresh session and sends close before stopping', async () => {
  const {supervisor, children, start} = setup();
  await start();
  const first = children[0];
  first?.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  await supervisor.command({kind: 'frame-ready', session: 1});
  first?.exit();
  expect(supervisor.state(true)).toMatchObject({
    entries: [{status: 'problem'}],
    panel: {key: 1, session: 1},
  });
  await supervisor.command({kind: 'restart', key: 1});
  expect(supervisor.state(true)).toMatchObject({
    entries: [{status: 'starting'}],
    panel: {key: 1, session: 2},
  });
  const second = children[1];
  second?.message({kind: 'ready'});
  expect(
    (await supervisor.command({kind: 'frame-ready', session: 1})).error,
  ).toBeDefined();
  await supervisor.command({kind: 'frame-ready', session: 2});
  expect(second?.sent.at(-1)).toEqual({kind: 'open'});
  const quitting = supervisor[Symbol.asyncDispose]();
  expect(second?.sent.slice(-2)).toEqual([{kind: 'close'}, {kind: 'stop'}]);
  await vi.advanceTimersByTimeAsync(1999);
  expect(second?.kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await quitting;
  expect(second?.kill).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('answers secrets only over the utility port and logs failures without their data', async () => {
  const {children, log, deliver, start, stop, secrets} = setup();
  await start();
  const child = children[0];
  child?.message({
    kind: 'secret',
    ticket: 1,
    request: {operation: 'get', name: 'token'},
  });
  secrets.set.mockRejectedValueOnce(new Error('private-write-error'));
  child?.message({
    kind: 'secret',
    ticket: 2,
    request: {operation: 'set', name: 'token', value: 'private-value'},
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(child?.sent).toContainEqual({
    kind: 'secret',
    ticket: 1,
    ok: true,
    value: 'test-secret',
  });
  expect(child?.sent).toContainEqual({kind: 'secret', ticket: 2, ok: false});
  expect(deliver).not.toHaveBeenCalled();
  const lines = JSON.stringify([
    log.info.mock.calls,
    log.warn.mock.calls,
    log.error.mock.calls,
  ]);
  expect(lines).not.toMatch(/test-secret|private-write-error|private-value/);
  await stop();
});

it('logs the cause when the plugin folder cannot be scanned', async () => {
  const log = {warn: vi.fn(), info: vi.fn(), error: vi.fn()};
  const failure = new Error('EACCES: plugins');
  new PluginSupervisor({
    ready: Promise.resolve(true),
    scan: async () => {
      throw failure;
    },
    data: () => {
      throw new Error('no plugin to read');
    },
    start: () => new Child(),
    appVersion: '1',
    changed: vi.fn(),
    deliver: vi.fn(),
    openWindow: () => undefined,
    openFolder: async () => undefined,
    log,
  });
  await vi.waitFor(() =>
    expect(log.warn).toHaveBeenCalledExactlyOnceWith(
      'Could not scan the plugin folder',
      failure,
    ),
  );
});
