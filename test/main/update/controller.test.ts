import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {UpdateController} from '@main/update/controller';
import type {UpdaterPort} from '@main/update/port';
import type {UpdateAction, UpdateSnapshot} from '@core/schema/app/update';
import {recordingLogger} from '@fixtures/main/displays/testing';

function setup() {
  let outputsOn = false;
  const updater = {
    check: vi.fn<UpdaterPort['check']>().mockResolvedValue('0.60.0'),
    download: vi.fn<UpdaterPort['download']>().mockResolvedValue(),
    install: vi.fn<UpdaterPort['install']>().mockResolvedValue(),
    dispose: vi.fn(),
  } satisfies UpdaterPort;
  const installAfterShutdown = vi.fn(
    async (
      install: () => Promise<void>,
      _version: string,
      onHandoff: () => void,
    ) => {
      onHandoff();
      await install();
      return true;
    },
  );
  const options = {
    updater,
    version: '0.59.0',
    outputsOn: () => outputsOn,
    changed: vi.fn<(snapshot: UpdateSnapshot) => void>(),
    installAfterShutdown,
    log: recordingLogger(),
  };
  const controller = new UpdateController(options);
  const act = (action: UpdateAction['action']): void =>
    controller.act({action, revision: controller.get().revision});
  return {
    controller,
    updater,
    options,
    act,
    live: (on: boolean) => {
      outputsOn = on;
      controller.outputsChanged();
    },
  };
}

describe('Hourly update checks', () => {
  const hour = 3600000;

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps one launch schedule across manual checks and stops on disposal', async () => {
    const {controller, updater, act, live} = setup();
    updater.check.mockResolvedValue(null);
    controller.launch();
    controller.launch();
    await vi.advanceTimersByTimeAsync(hour / 2);
    await controller.check();
    act('dismiss');
    live(true);
    await vi.advanceTimersByTimeAsync(hour / 2 - 1);
    expect(updater.check).toHaveBeenCalledTimes(2);
    updater.check.mockResolvedValue('0.60.0');
    await vi.advanceTimersByTimeAsync(1);
    expect(updater.check).toHaveBeenCalledTimes(3);
    expect(controller.get()).toMatchObject({
      visible: true,
      notice: true,
      outputsOn: true,
      status: {kind: 'available'},
    });
    act('dismiss');
    controller.dispose();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(hour);
    expect(updater.check).toHaveBeenCalledTimes(3);
  });

  it('keeps the snapshot and logs only the failed recheck', async () => {
    const {controller, updater, options} = setup();
    updater.check.mockResolvedValue(null);
    controller.launch();
    await vi.advanceTimersByTimeAsync(0);
    const previous = controller.get();
    options.changed.mockClear();
    const error = new Error('ENOTFOUND');
    updater.check.mockRejectedValueOnce(error);
    await vi.advanceTimersByTimeAsync(2 * hour);
    expect(updater.check).toHaveBeenCalledTimes(3);
    expect(options.changed).not.toHaveBeenCalled();
    expect(controller.get()).toEqual(previous);
    expect(options.log.entries.filter(entry => entry.level === 'warn')).toEqual(
      [
        {
          level: 'warn',
          message: 'Could not recheck for updates',
          detail: error,
        },
      ],
    );
  });

  it.each(['later', 'dismiss'] as const)(
    'keeps a version quiet after %s and offers the next one',
    async action => {
      const {controller, updater, act, options} = setup();
      controller.launch();
      await vi.advanceTimersByTimeAsync(hour);
      expect(updater.check).toHaveBeenCalledOnce();
      act(action);
      options.changed.mockClear();
      await vi.advanceTimersByTimeAsync(hour);
      expect(updater.check).toHaveBeenCalledTimes(2);
      expect(options.changed).not.toHaveBeenCalled();
      updater.check.mockResolvedValue('0.61.0');
      await vi.advanceTimersByTimeAsync(hour);
      expect(controller.get()).toMatchObject({
        visible: true,
        notice: true,
        status: {kind: 'available', version: '0.61.0'},
      });
    },
  );

  it('skips a pending check and an open result until the next hour', async () => {
    const {controller, updater} = setup();
    updater.check.mockResolvedValue(null);
    controller.launch();
    await vi.advanceTimersByTimeAsync(0);
    updater.check.mockReturnValueOnce(new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(2 * hour);
    await controller.check();
    expect(controller.get()).toMatchObject({
      visible: true,
      notice: false,
      status: {kind: 'checking'},
    });
    expect(updater.check).toHaveBeenCalledTimes(2);
    controller.dispose();
    const next = setup();
    next.updater.check.mockResolvedValue(null);
    next.controller.launch();
    await vi.advanceTimersByTimeAsync(0);
    await next.controller.check();
    await vi.advanceTimersByTimeAsync(hour);
    expect(next.updater.check).toHaveBeenCalledTimes(2);
    next.act('dismiss');
    await vi.advanceTimersByTimeAsync(hour);
    expect(next.updater.check).toHaveBeenCalledTimes(3);
  });

  it.each(['downloading', 'downloaded', 'installing', 'restarting'] as const)(
    'skips %s',
    async stage => {
      const {controller, updater, act, options} = setup();
      if (stage === 'downloading') {
        updater.download.mockReturnValue(new Promise(() => {}));
      }
      if (stage === 'installing') {
        options.installAfterShutdown.mockReturnValue(new Promise(() => {}));
      }
      controller.launch();
      await vi.advanceTimersByTimeAsync(0);
      act('download');
      await vi.advanceTimersByTimeAsync(0);
      if (stage === 'installing' || stage === 'restarting') act('install');
      await vi.advanceTimersByTimeAsync(hour);
      expect(controller.get().status.kind).toBe(stage);
      expect(updater.check).toHaveBeenCalledOnce();
    },
  );
});

describe('UpdateController', () => {
  it('shows an installation error and retries the installer', async () => {
    const {controller, updater, act} = setup();
    updater.install.mockRejectedValueOnce(new Error('Installer unavailable'));
    await controller.check();
    act('download');
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('downloaded'),
    );
    act('install');
    await vi.waitFor(() =>
      expect(controller.get().status).toMatchObject({
        kind: 'error',
        stage: 'install',
        version: '0.60.0',
      }),
    );
    act('retry');
    await vi.waitFor(() => expect(updater.install).toHaveBeenCalledTimes(2));
  });
  it('retries a failed download without asking for another check', async () => {
    const {controller, updater, act} = setup();
    updater.download.mockRejectedValueOnce(new Error('ENOTFOUND'));
    await controller.check();
    act('download');
    await vi.waitFor(() =>
      expect(controller.get().status).toMatchObject({
        kind: 'error',
        stage: 'download',
        version: '0.60.0',
      }),
    );
    act('retry');
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('downloaded'),
    );
    expect(updater.install).not.toHaveBeenCalled();
    act('install');
    await vi.waitFor(() => expect(updater.install).toHaveBeenCalledOnce());
    expect(updater.check).toHaveBeenCalledOnce();
    expect(updater.download).toHaveBeenCalledTimes(2);
  });
  it('allows the launch offer to start a download and waits for restart confirmation', async () => {
    const {controller, updater, act} = setup();
    controller.launch();
    controller.launch();
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('available'),
    );
    expect(updater.check).toHaveBeenCalledOnce();
    act('download');
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('downloaded'),
    );
    expect(updater.install).not.toHaveBeenCalled();
    act('install');
    await vi.waitFor(() => expect(updater.install).toHaveBeenCalledOnce());
  });

  it.each(['latest', 'offline'] as const)(
    'keeps launch %s silent',
    async outcome => {
      const {controller, updater} = setup();
      if (outcome === 'latest') updater.check.mockResolvedValue(null);
      else updater.check.mockRejectedValue(new Error('ENOTFOUND'));
      await controller.check(false);
      expect(controller.get().visible).toBe(false);
      expect(updater.download).not.toHaveBeenCalled();
    },
  );

  it('downloads and installs after an explicit manual confirmation', async () => {
    const {controller, updater, act, options, live} = setup();
    updater.download.mockImplementation(async progress => {
      progress(42);
    });
    live(true);
    await controller.check();
    expect(controller.get()).toMatchObject({
      status: {kind: 'available'},
      notice: false,
      outputsOn: true,
    });
    expect(updater.download).not.toHaveBeenCalled();
    act('download');
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('downloaded'),
    );
    expect(updater.install).not.toHaveBeenCalled();
    act('install');
    await vi.waitFor(() => expect(updater.install).toHaveBeenCalledOnce());
    expect(
      options.changed.mock.calls.some(
        ([state]) =>
          state.status.kind === 'downloading' && state.status.percent === 42,
      ),
    ).toBe(true);
    expect(
      options.changed.mock.calls.some(
        ([state]) => state.status.kind === 'restarting',
      ),
    ).toBe(true);
  });

  it('gives a busy notice without starting another check', async () => {
    const {controller, updater} = setup();
    let finish: (value: string | null) => void = () => undefined;
    updater.check.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    controller.launch();
    await controller.check();
    expect(controller.get()).toMatchObject({visible: true, busy: true});
    expect(updater.check).toHaveBeenCalledOnce();
    finish(null);
    await vi.waitFor(() =>
      expect(controller.get().status).toEqual({
        kind: 'latest',
        version: '0.59.0',
      }),
    );
  });

  it('reports the current version for a manual latest result', async () => {
    const {controller, updater} = setup();
    updater.check.mockResolvedValue(null);
    await controller.check();
    expect(controller.get()).toMatchObject({
      visible: true,
      status: {kind: 'latest', version: '0.59.0'},
    });
  });

  it.each(['check', 'download'] as const)(
    'reports a confirmed network cause for a manual %s error',
    async operation => {
      const {controller, updater, act} = setup();
      updater[operation].mockRejectedValue(
        new Error('net::ERR_INTERNET_DISCONNECTED'),
      );
      await controller.check();
      if (operation === 'download') act('download');
      await vi.waitFor(() =>
        expect(controller.get()).toMatchObject({
          visible: true,
          status: {
            kind: 'error',
            stage: operation,
            reasonKind: 'network',
            reason: '네트워크에 연결하지 못했습니다.',
          },
        }),
      );
    },
  );

  it('requires a fresh manual check after dismissing the launch notice', async () => {
    const {controller, updater, act} = setup();
    await controller.check(false);
    act('dismiss');
    await controller.check();
    expect(controller.get()).toMatchObject({
      visible: true,
      notice: false,
      status: {kind: 'available'},
    });
    expect(updater.check).toHaveBeenCalledTimes(2);
    expect(updater.install).not.toHaveBeenCalled();
  });

  it('rejects stale actions and restores the question when shutdown is cancelled', async () => {
    const {controller, options, updater, act, live} = setup();
    await controller.check();
    const revision = controller.get().revision;
    live(true);
    controller.act({action: 'download', revision});
    expect(updater.download).not.toHaveBeenCalled();
    options.installAfterShutdown.mockResolvedValue(false);
    act('download');
    await vi.waitFor(() =>
      expect(controller.get()).toMatchObject({
        visible: true,
        status: {kind: 'downloaded'},
      }),
    );
    act('install');
    await vi.waitFor(() =>
      expect(options.installAfterShutdown).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() =>
      expect(controller.get().status.kind).toBe('downloaded'),
    );
    expect(updater.install).not.toHaveBeenCalled();
  });

  it('does not check for disabled builds or after disposal', async () => {
    const {options} = setup();
    const controller = new UpdateController({...options, updater: null});
    controller.launch();
    expect(options.updater.check).not.toHaveBeenCalled();
    await controller.check();
    expect(controller.get().status.kind).toBe('unsupported');
    controller.dispose();
    controller.launch();
    expect(options.updater.check).not.toHaveBeenCalled();
  });
});
