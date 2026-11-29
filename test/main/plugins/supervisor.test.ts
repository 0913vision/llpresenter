import {afterEach, expect, it, vi} from 'vitest';
import type {HostMessage} from '@core/schema/plugins/messages';
import {PluginSupervisor} from '@main/plugins/supervisor';
import type {PluginProcess} from '@main/plugins/process';
import type {PluginFolder} from '@main/plugins/scan';
import type {PluginData, PluginValues} from '@main/plugins/storage';

const clock: PluginFolder = {
  name: 'clock',
  main: 'plugins/clock/index.js',
  manifest: {
    id: 'clock',
    name: 'Clock',
    version: '1',
    api: 1,
    main: 'index.js',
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
  const launch = Promise.withResolvers<boolean>();
  const children: Child[] = [];
  const log = {warn: vi.fn(), info: vi.fn(), error: vi.fn()};
  const data: PluginData = {
    folder: 'plugin-data/clock',
    enabled: async () => enabled,
    setEnabled: async value => {
      enabled = value;
    },
    read: async () => ({
      plain: {title: 'Kept title'},
      secret: {password: 'sensitive-value'},
    }),
    save: vi.fn(async (values: PluginValues) => values),
  };
  const folders = [clock];
  const supervisor = new PluginSupervisor({
    ready: launch.promise,
    scan: async () => folders,
    data: () => data,
    start: () => {
      const child = new Child();
      children.push(child);
      return child;
    },
    appVersion: '1',
    changed: vi.fn(),
    openFolder: async () => undefined,
    log,
  });
  return {supervisor, launch, children, log, folders, data};
}

afterEach(() => vi.useRealTimers());

it('waits for launch, times out activation, and restarts only on request', async () => {
  vi.useFakeTimers();
  const {supervisor, launch, children, log} = setup();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(children).toHaveLength(0);
  launch.resolve(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(children[0]?.sent[0]).toMatchObject({
    kind: 'start',
    api: 1,
    kept: {password: 'sensitive-value'},
  });
  expect(supervisor.state(true).entries[0]?.status).toBe('starting');
  await vi.advanceTimersByTimeAsync(9_999);
  expect(children[0]?.kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(children[0]?.kill).toHaveBeenCalledOnce();
  expect(supervisor.state(true).entries[0]?.status).toBe('problem');
  expect(log.warn).toHaveBeenCalledTimes(1);
  await supervisor.command({kind: 'refresh'});
  expect(children).toHaveLength(1);
  await supervisor.command({kind: 'restart', key: 1});
  await vi.advanceTimersByTimeAsync(0);
  expect(children).toHaveLength(2);
  children[1]?.message({kind: 'ready'});
  expect(supervisor.state(true).entries[0]?.status).toBe('on');
  children[1]?.exit();
  expect(supervisor.state(true).entries[0]?.status).toBe('problem');
  expect(children[1]?.kill).not.toHaveBeenCalled();
  await supervisor[Symbol.asyncDispose]();
});

it('starts new plugins off and stops a removed plugin after closing its panel', async () => {
  vi.useFakeTimers();
  const {supervisor, launch, folders, children} = setup(false);
  launch.resolve(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(supervisor.state(true).entries[0]?.status).toBe('off');
  expect(children).toHaveLength(0);
  expect(
    (await supervisor.command({kind: 'open', key: 1})).error,
  ).toBeDefined();
  await supervisor.command({kind: 'enable', key: 1, enabled: true});
  await vi.advanceTimersByTimeAsync(0);
  const child = children[0];
  child?.message({kind: 'ready'});
  expect(await supervisor.command({kind: 'open', key: 1})).toEqual({});
  folders.length = 0;
  const refreshing = supervisor.command({kind: 'refresh'});
  await vi.advanceTimersByTimeAsync(0);
  expect(child?.sent.map(message => message.kind)).toEqual([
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
  await supervisor[Symbol.asyncDispose]();
});

it('drops malformed messages and bounds actions and shutdown', async () => {
  vi.useFakeTimers();
  const {supervisor, launch, children, log, data} = setup();
  launch.resolve(true);
  await vi.advanceTimersByTimeAsync(0);
  const child = children[0];
  child?.message({kind: 'set', rows: [{kind: 'image'}]});
  expect(log.warn).toHaveBeenCalledExactlyOnceWith('Dropped plugin message', {
    id: 'clock',
    reason: 'invalid message shape',
  });
  child?.message({
    kind: 'set',
    rows: [
      {id: 'run', kind: 'button', label: 'Run'},
      {
        id: 'value',
        kind: 'value',
        label: 'Value',
        text: 'Plugin-authored value',
      },
      {id: 'password', kind: 'secret', label: 'Password', keep: true},
    ],
  });
  child?.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  expect(supervisor.state(true).panel?.rows[1]).toMatchObject({
    text: 'Plugin-authored value',
  });
  expect(supervisor.state(false).panel).toBeNull();
  const secret = supervisor.command({
    kind: 'action',
    key: 1,
    action: {id: 'password', value: 'new-password'},
  });
  child?.message({kind: 'log', level: 'info', text: 'Saving\r\npassword'});
  expect(log.info).toHaveBeenLastCalledWith('Plugin log', {
    id: 'clock',
    text: 'Saving  password',
  });
  child?.message({kind: 'answer', ticket: 1, result: {}});
  expect(await secret).toEqual({});
  expect(data.save).toHaveBeenCalledWith(expect.anything(), {
    id: 'password',
    value: 'new-password',
    secret: true,
  });
  const hanging = supervisor.command({
    kind: 'action',
    key: 1,
    action: {id: 'run'},
  });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await hanging).toEqual({error: '플러그인이 응답하지 않습니다.'});
  const quitting = supervisor[Symbol.asyncDispose]();
  expect(child?.sent.slice(-2)).toEqual([{kind: 'close'}, {kind: 'stop'}]);
  await vi.advanceTimersByTimeAsync(1_999);
  expect(child?.kill).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await quitting;
  expect(child?.kill).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('restores kept values on the first set and reopens the panel when its plugin restarts', async () => {
  vi.useFakeTimers();
  const {supervisor, launch, children} = setup();
  launch.resolve(true);
  await vi.advanceTimersByTimeAsync(0);
  const first = children[0];
  first?.message({kind: 'ready'});
  await supervisor.command({kind: 'open', key: 1});
  const row = {
    id: 'title',
    kind: 'text',
    label: 'Title',
    value: 'Default',
    keep: true,
  };
  first?.message({kind: 'set', rows: [row]});
  expect(supervisor.state(true).panel?.rows[0]).toMatchObject({
    value: 'Kept title',
  });
  first?.message({kind: 'set', rows: [{...row, value: 'Latest'}]});
  expect(supervisor.state(true).panel?.rows[0]).toMatchObject({
    value: 'Latest',
  });
  first?.exit();
  expect(supervisor.state(true)).toMatchObject({
    entries: [{key: 1, status: 'problem'}],
    panel: {key: 1, rows: []},
  });
  await supervisor.command({kind: 'restart', key: 1});
  await vi.advanceTimersByTimeAsync(0);
  expect(supervisor.state(true)).toMatchObject({
    entries: [{key: 1, status: 'starting'}],
    panel: {key: 1, rows: []},
  });
  const second = children[1];
  second?.message({kind: 'ready'});
  expect(second?.sent.at(-1)).toEqual({kind: 'open'});
  const stopped = supervisor[Symbol.asyncDispose]();
  second?.message({kind: 'stopped'});
  await stopped;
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
