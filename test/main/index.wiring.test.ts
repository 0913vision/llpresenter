import {
  ENTRY_TEST_TIMEOUT_MS,
  mocks,
  startMain,
  deferred,
  beforeQuit,
} from '@fixtures/main/indexWiringFixtures';
import {join} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {PLUGIN_SCHEME} from '@core/schema/plugins/uiMessage';
import {slideNotesEndpoints} from '@contracts/ipc/slideNotes';

describe('main entry wiring', {timeout: ENTRY_TEST_TIMEOUT_MS}, () => {
  it('watches window creation and power events only during the session', async () => {
    await startMain();
    const {powerMonitor} = mocks.electron;
    expect(mocks.appHandlers.get('browser-window-created')).toHaveLength(1);
    expect(powerMonitor.on.mock.calls.map(([event]) => event)).toEqual([
      'suspend',
      'resume',
      'lock-screen',
      'unlock-screen',
    ]);
    expect(powerMonitor.off).not.toHaveBeenCalled();
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(mocks.appHandlers.get('browser-window-created')).toHaveLength(0);
    expect(powerMonitor.off.mock.calls).toEqual(powerMonitor.on.mock.calls);
  });

  it('registers slide notes in the packaged app and disposes their channels', async () => {
    const {ipcMain} = mocks.electron;
    await startMain();
    const {channel} = slideNotesEndpoints.dockZone;
    expect(ipcMain.on).toHaveBeenCalledWith(channel, expect.any(Function));
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(ipcMain.removeListener).toHaveBeenCalledWith(
      channel,
      expect.any(Function),
    );
  });

  it('requires strict renderer confirmation and durable stores before update disposal', async () => {
    await startMain();
    const update = mocks.updateContexts[0];
    if (update === undefined) throw new Error('Missing update registration');
    mocks.storeSavePending.mockResolvedValue(false);
    const install = vi.fn();
    expect(
      await update.shutdown.quitForUpdate(install, () => true, {
        savePending: update.savePending,
        verifyClean: update.verifyClean,
      }),
    ).toBe(false);
    expect(mocks.screensWindowClose).toHaveBeenCalledWith(true);
    expect(mocks.confirmClose).toHaveBeenCalledWith(true);
    expect(mocks.storeSavePending).toHaveBeenCalledOnce();
    expect(mocks.storeDispose).not.toHaveBeenCalled();
    expect(mocks.updateStop).not.toHaveBeenCalled();
    expect(mocks.electron.app.quit).not.toHaveBeenCalled();
    expect(install).not.toHaveBeenCalled();
  });

  it('waits for slow startup before checking updater wiring', async () => {
    const gate = deferred();
    mocks.appConfigGate.promise = gate.promise;
    const started = startMain().then(
      control => ({control, error: undefined}),
      (error: unknown) => ({control: undefined, error}),
    );
    await vi.waitFor(() => expect(mocks.order).toContain('app.json'), {
      timeout: 10_000,
    });
    await new Promise(resolve => setTimeout(resolve, 1200));
    gate.resolve();
    const result = await started;
    expect(result.error).toBeUndefined();
    expect(result.control).toBeDefined();
    expect(mocks.updateContexts).toHaveLength(1);
  });

  it('starts remote control with the control window and releases it at shutdown', async () => {
    const control = await startMain();
    expect(mocks.remoteContexts).toHaveLength(1);
    expect(mocks.remoteContexts[0]).toHaveProperty(
      'control.webContents',
      control.webContents,
    );
    expect(mocks.remoteContexts[0]).toHaveProperty(
      'foundation.launchIdle.ready',
      expect.any(Promise),
    );
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.remoteStop).toHaveBeenCalledOnce();
    expect(mocks.remoteStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
  it('defers the updater until launch readiness and disposes it during shutdown', async () => {
    const control = await startMain();
    expect(mocks.updateContexts).toHaveLength(1);
    expect(mocks.updateContexts[0]).toHaveProperty(
      'control.webContents',
      control.webContents,
    );
    expect(mocks.updateContexts[0]).toHaveProperty(
      'ready',
      expect.any(Promise),
    );
    expect(mocks.updateContexts[0]).toHaveProperty('enabled', false);
    expect(mocks.updateContexts[0]).toHaveProperty(
      'savePending',
      mocks.storeSavePending,
    );
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(mocks.updateStop).toHaveBeenCalledOnce();
  });

  it('serves plugin pages during the session and removes the protocol on quit', async () => {
    await startMain();
    expect(mocks.electron.protocol.handle).toHaveBeenCalledExactlyOnceWith(
      PLUGIN_SCHEME,
      expect.any(Function),
    );
    expect(mocks.electron.protocol.unhandle).not.toHaveBeenCalled();
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(mocks.electron.protocol.unhandle).toHaveBeenCalledExactlyOnceWith(
      PLUGIN_SCHEME,
    );
  });
  it('registers fonts for the control window and stops enumeration before closing data', async () => {
    const control = await startMain();
    expect(mocks.fontContexts).toHaveLength(1);
    expect(mocks.fontContexts[0]).toHaveProperty(
      'control.webContents',
      control.webContents,
    );
    expect(mocks.fontContexts[0]).toHaveProperty('log.warn');
    expect(mocks.fontContexts[0]).toHaveProperty('ready', expect.any(Promise));
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.fontsStop).toHaveBeenCalledOnce();
    expect(mocks.fontsStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('gives the Bible lookup the settings and stops it before closing data', async () => {
    await startMain();
    expect(mocks.bibleContexts).toEqual([
      expect.objectContaining({
        settings: mocks.settings,
      }),
    ]);
    expect(mocks.bibleContexts[0]).toHaveProperty('log');
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.bibleStop).toHaveBeenCalledOnce();
    expect(mocks.scoreVisionStop).toHaveBeenCalledOnce();
    expect(mocks.scoreVisionStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.recordStop.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(mocks.bibleStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
  it('starts a crashed session in standby and removes its marker after saving the data store', async () => {
    const finish = deferred();
    onTestFinished(finish.resolve);
    mocks.recovery.cleanExit.mockReturnValue(finish.promise);
    mocks.recovery.crashed = true;
    await startMain();
    expect(mocks.outputContexts[0]?.store.state.outputs).toEqual({});
    expect(mocks.macroContexts).toEqual([
      expect.objectContaining({launch: 'restore'}),
    ]);
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.recovery.cleanExit).toHaveBeenCalledOnce(),
    );
    expect(mocks.storeDispose.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.recovery.cleanExit.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(mocks.electron.app.releaseSingleInstanceLock).not.toHaveBeenCalled();
    expect(mocks.electron.app.quit).not.toHaveBeenCalled();
    finish.resolve();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
  it('leaves a crashed launch, its record, and the held-back startup macros to recovery', async () => {
    mocks.recovery.crashed = true;
    await startMain();
    const userData = mocks.electron.app.getPath('userData');
    const file = join(userData, 'recovery', 'live.json');
    const store = mocks.outputContexts[0]?.store;
    expect(mocks.recordOptions).toMatchObject([{file, store}]);
    expect(mocks.recoveryOptions).toMatchObject([
      {
        crashed: true,
        file,
        store,
        record: mocks.writers[0],
        runStartupMacros: mocks.macrosStartFresh,
      },
    ]);
    expect(mocks.recoveryPorts).toHaveLength(1);
    expect(mocks.recoveryStart).toHaveBeenCalledOnce();
    expect(mocks.recordStart).not.toHaveBeenCalled();
  });

  it('starts recovery on a normal launch and marks quitting before anything else stops', async () => {
    const lastWrite = deferred();
    onTestFinished(lastWrite.resolve);
    mocks.recordSettled.mockReturnValue(lastWrite.promise);
    await startMain();
    expect(mocks.recoveryOptions).toMatchObject([{crashed: false}]);
    expect(mocks.recoveryStart).toHaveBeenCalledOnce();
    beforeQuit();
    await vi.waitFor(() => expect(mocks.recordSettled).toHaveBeenCalledOnce());
    const order = [
      mocks.recovery.markQuitting,
      mocks.recordStop,
      mocks.scenarioStop,
      mocks.outputsStop,
      mocks.appConfig.flush,
      mocks.storeDispose,
      mocks.recoveryChannelsStop,
      mocks.recordSettled,
    ].map(step => step.mock.invocationCallOrder[0] ?? Infinity);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every(Number.isFinite)).toBe(true);
    expect(mocks.recovery.cleanExit).not.toHaveBeenCalled();
    lastWrite.resolve();
    await vi.waitFor(() =>
      expect(mocks.recovery.cleanExit).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('connects macro execution to the shared live and data stores and stops it before closing data', async () => {
    await startMain();
    expect(mocks.macroContexts[0]).toHaveProperty('launch', 'normal');
    expect(mocks.macroContexts).toHaveLength(1);
    expect(mocks.macroContexts[0]).toHaveProperty(
      'store',
      mocks.outputContexts[0]?.store,
    );
    expect(mocks.macroContexts[0]).toHaveProperty(
      'data.settings',
      mocks.settings,
    );
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.macrosStop).toHaveBeenCalledOnce();
    expect(mocks.macrosStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
  it('starts independent audio output and releases it before the data store', async () => {
    await startMain();
    expect(mocks.audioContexts).toEqual([
      expect.objectContaining({
        store: mocks.outputContexts[0]?.store,
        windowMode: 'normal',
        playbackProblems: mocks.playbackProblems,
      }),
    ]);
    expect(mocks.outputContexts[0]).toHaveProperty(
      'playbackProblems',
      mocks.playbackProblems,
    );
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.audioStop).toHaveBeenCalledOnce();
    expect(mocks.playbackProblemsStop).toHaveBeenCalledOnce();
    expect(mocks.audioStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.playbackProblemsStop.mock.invocationCallOrder[0] ?? Infinity,
    );
    expect(mocks.audioStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
  it('connects overlay settings to the live store and stops overlays before closing the data store', async () => {
    await startMain();
    expect(mocks.overlayContexts).toEqual([
      expect.objectContaining({
        store: mocks.outputContexts[0]?.store,
        settings: mocks.settings,
      }),
    ]);
    expect(mocks.outputContexts).toEqual([
      expect.objectContaining({settings: mocks.settings}),
    ]);
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.overlaysStop).toHaveBeenCalledOnce();
    expect(mocks.overlaysStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('registers text import for the control window and removes its handlers on shutdown', async () => {
    await startMain();
    expect(mocks.textImportContexts).toEqual([
      expect.objectContaining({
        control: mocks.opened.control,
        windowMode: 'normal',
      }),
    ]);
    expect(mocks.powerpointImportContexts).toEqual([
      expect.objectContaining({
        control: mocks.opened.control,
        windowMode: 'normal',
      }),
    ]);
    beforeQuit();
    await vi.waitFor(() => expect(mocks.textImportStop).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(mocks.powerpointImportStop).toHaveBeenCalledOnce(),
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('registers one settings window owner and disposes it before saving app.json', async () => {
    await startMain();
    expect(mocks.screensWindowContexts).toEqual([
      expect.objectContaining({
        control: mocks.opened.control,
        screens: {config: mocks.appConfig},
        zoom: mocks.zoom,
        mode: 'normal',
      }),
    ]);
    const flushed = deferred();
    mocks.screensWindowClose.mockReturnValueOnce(
      flushed.promise.then(() => true),
    );
    beforeQuit();
    await new Promise(resolve => setImmediate(resolve));
    expect(mocks.confirmClose).not.toHaveBeenCalled();
    expect(mocks.storeDispose).not.toHaveBeenCalled();
    flushed.resolve();
    await vi.waitFor(() => expect(mocks.appConfig.flush).toHaveBeenCalled());
    expect(mocks.screensWindowStop).toHaveBeenCalledOnce();
    expect(mocks.screensWindowStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.appConfig.flush.mock.invocationCallOrder.at(-1) ?? -Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('asks the control window to flush before saving and keeps running when it refuses', async () => {
    mocks.confirmClose.mockResolvedValueOnce(false);
    await startMain();
    expect(mocks.closeContexts).toEqual([
      expect.objectContaining({control: mocks.opened.control}),
    ]);
    expect(beforeQuit().prevented).toBe(true);
    await vi.waitFor(() => expect(mocks.confirmClose).toHaveBeenCalledOnce());
    await new Promise(resolve => setImmediate(resolve));
    expect(mocks.scenarioStop).not.toHaveBeenCalled();
    expect(mocks.uiDispose).not.toHaveBeenCalled();
    expect(mocks.electron.app.quit).not.toHaveBeenCalled();
    expect(beforeQuit().prevented).toBe(true);
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(mocks.confirmClose).toHaveBeenCalledTimes(2);
    expect(mocks.confirmClose.mock.invocationCallOrder[1]).toBeLessThan(
      mocks.scenarioStop.mock.invocationCallOrder[0] ?? -Infinity,
    );
    expect(mocks.closeStop).toHaveBeenCalledOnce();
    expect(mocks.storeDispose.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeStop.mock.invocationCallOrder[0] ?? -Infinity,
    );
  });

  it('reports the live store problems to the windows and stops on shutdown', async () => {
    await startMain();
    expect(mocks.problemContexts).toEqual([
      expect.objectContaining({source: mocks.outputContexts[0]?.store}),
    ]);
    expect(mocks.storeOptions[0]).toHaveProperty('problems', mocks.problemFeed);
    const options = mocks.recordOptions[0];
    if (options === undefined) {
      throw new Error('Missing recovery writer options');
    }
    const standing = mocks.problemFeed.addStanding.mock.calls[0]?.[0];
    expect(standing?.()).toEqual([]);
    options.onFailureChanged?.(true);
    const failed = {kind: 'protection-write', target: 'record', failed: true};
    expect(mocks.problemFeed.push).toHaveBeenLastCalledWith(failed);
    expect(standing?.()).toEqual([failed]);
    options.onFailureChanged?.(false);
    expect(standing?.()).toEqual([]);
    beforeQuit();
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
    expect(mocks.problemsStop).toHaveBeenCalledOnce();
    expect(
      mocks.problemFeed.addStanding.mock.results[0]?.value,
    ).toHaveBeenCalledOnce();
  });

  it('connects the media backend to the data store and the control window and stops it before closing data', async () => {
    await startMain();
    expect(mocks.mediaBackendContexts).toEqual([
      expect.objectContaining({
        control: mocks.opened.control,
        windowMode: 'normal',
      }),
    ]);
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.mediaBackendStop).toHaveBeenCalledOnce();
    expect(mocks.mediaBackendStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? -Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });

  it('registers theme output and releases it before closing data', async () => {
    await startMain();
    expect(mocks.themeOutputContexts).toMatchObject([
      {store: mocks.outputContexts[0]?.store},
    ]);
    beforeQuit();
    await vi.waitFor(() => expect(mocks.storeDispose).toHaveBeenCalledOnce());
    expect(mocks.themeOutputStop).toHaveBeenCalledOnce();
    expect(mocks.themeOutputStop.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.storeDispose.mock.invocationCallOrder[0] ?? Infinity,
    );
    await vi.waitFor(() =>
      expect(mocks.electron.app.quit).toHaveBeenCalledOnce(),
    );
  });
});
