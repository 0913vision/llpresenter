import {EventEmitter} from 'node:events';
import {beforeEach, expect, onTestFinished, vi} from 'vitest';
import type {LiveCommand} from '@core/schema/live/liveCommand';
import type {LiveState} from '@core/schema/live/live';
import {makeTempDir} from '@fixtures/tempDir';
import type {LiveStore} from '@main/live/store';
import type {MediaBackendRegistration} from '@main/media/register';
import type {MediaHandlerOptions} from '@main/windows/mediaResponse';
import type {StandingProblems} from '@main/base/problemFeed';
import type {RecoveryRecordWriter} from '@main/live/recovery/recordWriter';
import type {registerUpdates} from '@main/update/register';

// NOTE(0913vision): Each test imports the whole main process afresh, which
// takes several seconds under coverage on a busy machine.
export const ENTRY_TEST_TIMEOUT_MS = 30_000;

const mocks = vi.hoisted(() => {
  const order: string[] = [];
  const storeOptions: unknown[] = [];
  const mediaOptions: MediaHandlerOptions[] = [];
  const soakSources: unknown[] = [];
  const outputContexts: Array<{readonly store: LiveStore}> = [];
  const scenarioDispatch: {current: ((command: LiveCommand) => void) | null} = {
    current: null,
  };
  const opened: {control: unknown} = {control: null};
  const appHandlers = new Map<string, Array<(...args: unknown[]) => void>>();
  return {
    order,
    remoteContexts: new Array<unknown>(),
    remoteStop: vi.fn<() => void>(),
    updateContexts: new Array<Parameters<typeof registerUpdates>[0]>(),
    updateStop: vi.fn<() => void>(),
    overlayContexts: new Array<unknown>(),
    audioContexts: new Array<unknown>(),
    audioStop: vi.fn<() => void>(),
    themeOutputContexts: new Array<unknown>(),
    themeOutputStop: vi.fn<() => void>(),
    recovery: {
      crashed: false,
      markQuitting: vi.fn<() => Promise<void>>(),
      cleanExit: vi.fn<() => Promise<void>>(),
    },
    recordOptions: new Array<
      ConstructorParameters<typeof RecoveryRecordWriter>[0]
    >(),
    writers: new Array<unknown>(),
    recoveryOptions: new Array<unknown>(),
    recoveryStart: vi.fn<() => Promise<void>>(),
    recoveryPorts: new Array<unknown>(),
    recoveryChannelsStop: vi.fn<() => void>(),
    macrosStartFresh: vi.fn<() => Promise<void>>(),
    recordStart: vi.fn<() => void>(),
    recordStop: vi.fn<() => void>(),
    recordSettled: vi.fn<() => Promise<void>>(),
    recordPersistOutputs: vi.fn<(state: LiveState) => Promise<boolean>>(),
    macroContexts: new Array<unknown>(),
    macrosStop: vi.fn<() => void>(),
    overlaysStop: vi.fn<() => void>(),
    settings: Promise.resolve(null),
    textImportContexts: new Array<unknown>(),
    textImportStop: vi.fn<() => void>(),
    powerpointImportContexts: new Array<unknown>(),
    powerpointImportStop: vi.fn<() => void>(),
    screensWindowContexts: new Array<unknown>(),
    screensWindowStop: vi.fn<() => void>(),
    screensWindowClose: vi.fn<() => Promise<boolean>>(),
    bibleContexts: new Array<unknown>(),
    bibleStop: vi.fn<() => void>(),
    scoreVisionStop: vi.fn<() => void>(),
    fontContexts: new Array<unknown>(),
    fontsStop: vi.fn<() => void>(),
    mediaBackendContexts: new Array<MediaBackendRegistration>(),
    analysisOptions: new Array<unknown>(),
    analysis: {
      lentFile: vi.fn<(token: string) => string | null>(() => 'a.mp4'),
      analyse: vi.fn(),
      thumbnailOf: vi.fn<(mediaId: string) => Promise<string | null>>(() =>
        Promise.resolve('thumb.jpg'),
      ),
      saveThumbnail: vi.fn(),
      dispose: vi.fn<() => void>(),
    },
    mediaBackendStop: vi.fn<() => Promise<void>>(),
    closeContexts: new Array<unknown>(),
    confirmClose: vi.fn<() => Promise<boolean>>(),
    closeStop: vi.fn<() => void>(),
    problemContexts: new Array<unknown>(),
    problemsStop: vi.fn<() => void>(),
    problemFeed: {
      report: vi.fn(),
      push: vi.fn(),
      addStanding: vi.fn<(source: StandingProblems) => () => void>(() =>
        vi.fn(),
      ),
    },
    playbackProblems: {},
    playbackProblemsStop: vi.fn<() => void>(),
    appHandlers,
    electron: {
      BrowserWindow: {getAllWindows: () => []},
      powerMonitor: {
        on: vi.fn<(event: string, listener: () => void) => void>(),
        off: vi.fn<(event: string, listener: () => void) => void>(),
      },
      dialog: {showErrorBox: vi.fn()},
      ipcMain: {
        handle: vi.fn(),
        removeHandler: vi.fn(),
        on: vi.fn(),
        removeListener: vi.fn(),
      },
      protocol: {
        registerSchemesAsPrivileged: vi.fn(),
        handle: vi.fn(),
        unhandle: vi.fn(),
      },
      screen: {on: vi.fn(), removeListener: vi.fn()},
      app: {
        setPath: vi.fn(),
        getPath: vi.fn<(name: string) => string>(),
        getVersion: () => '0.0.0',
        getName: () => 'LoveLight',
        isPackaged: true,
        requestSingleInstanceLock: () => true,
        releaseSingleInstanceLock: vi.fn(),
        quit: vi.fn(),
        exit: vi.fn(),
        on: (event: string, handler: (...args: unknown[]) => void) => {
          appHandlers.set(event, [...(appHandlers.get(event) ?? []), handler]);
        },
        off: (event: string, handler: (...args: unknown[]) => void) => {
          appHandlers.set(
            event,
            (appHandlers.get(event) ?? []).filter(
              listener => listener !== handler,
            ),
          );
        },
        once: (event: string, handler: (...args: unknown[]) => void) => {
          const once = (...args: unknown[]): void => {
            appHandlers.set(
              event,
              (appHandlers.get(event) ?? []).filter(
                listener => listener !== once,
              ),
            );
            handler(...args);
          };
          appHandlers.set(event, [...(appHandlers.get(event) ?? []), once]);
        },
        whenReady: () => Promise.resolve(),
      },
    },
    uiDispose: vi.fn<() => Promise<void>>(),
    zoom: {attachControl: vi.fn(), dispose: vi.fn()},
    zoomForControl: new Array<{readonly onOpen?: () => void}>(),
    soakStop: vi.fn<() => Promise<void>>(),
    soakSources,
    scenarioStop: vi.fn<() => void>(),
    scenarioDispatch,
    outputsStop: vi.fn<() => void>(),
    outputContexts,
    frameRates: vi.fn<() => readonly unknown[]>(() => []),
    storeDispose: vi.fn<() => Promise<void>>(),
    storeSavePending: vi.fn<() => Promise<boolean>>(),
    appConfigGate: {promise: Promise.resolve()},
    appConfig: {
      flush: vi.fn<() => Promise<void>>(),
      savePending: vi.fn<() => Promise<boolean>>(),
      launchTimes: {},
      setLaunchTimes: vi.fn(),
    },
    storeOptions,
    findMediaFile: vi.fn<(mediaId: string) => Promise<string | null>>(),
    mediaRoots: vi.fn<() => readonly string[]>(),
    mediaOptions,
    opened,
    splash: {
      isDestroyed: vi.fn(() => false),
      close: vi.fn(),
      once: vi.fn<(_event: string, callback: () => void) => void>(),
    },
    barAdvance: vi.fn(),
    barEnd: vi.fn(),
    controlWindow: {
      isMinimized: vi.fn(() => true),
      restore: vi.fn(),
      focus: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isMaximized: vi.fn(() => true),
      destroy: vi.fn(),
    },
  };
});

vi.mock('electron', () => mocks.electron);
vi.mock('@main/application/remote', () => ({
  registerRemote: (foundation: unknown, control: unknown) => {
    mocks.remoteContexts.push({foundation, control});
    return mocks.remoteStop;
  },
}));
vi.mock('@main/update/register', () => ({
  registerUpdates: (context: Parameters<typeof registerUpdates>[0]) => {
    mocks.updateContexts.push(context);
    return mocks.updateStop;
  },
  updatesAllowed: () => false,
}));
vi.mock('@main/windows/settingsWindow', () => ({
  registerSettingsWindow: (context: unknown) => {
    mocks.screensWindowContexts.push(context);
    return {
      close: mocks.screensWindowClose,
      dispose: mocks.screensWindowStop,
      replaceControl: vi.fn(),
    };
  },
}));
vi.mock('@main/bible/register', () => ({
  registerBible: (context: unknown) => {
    mocks.bibleContexts.push(context);
    return mocks.bibleStop;
  },
}));
vi.mock('@main/import/scoreVision/start', () => ({
  startScoreVision: () => ({stop: mocks.scoreVisionStop, vision: undefined}),
}));
vi.mock('@main/fonts/register', () => ({
  registerFonts: (control: unknown, log: unknown, ready?: Promise<boolean>) => {
    mocks.fontContexts.push({control, log, ready});
    return mocks.fontsStop;
  },
}));
vi.mock('@main/live/recovery/session', () => ({
  RECOVERY_RECORD_FILE: 'live.json',
  openRecoverySession: () => {
    mocks.order.push('recovery session');
    return Promise.resolve(mocks.recovery);
  },
}));
vi.mock('@main/live/recovery/recordWriter', () => ({
  openServiceIdOf: () => () => null,
  RecoveryRecordWriter: class {
    constructor(
      options: ConstructorParameters<typeof RecoveryRecordWriter>[0],
    ) {
      mocks.recordOptions.push(options);
      mocks.writers.push(this);
    }
    start = mocks.recordStart;
    stop = mocks.recordStop;
    settled = mocks.recordSettled;
    persistOutputs = mocks.recordPersistOutputs;
  },
}));
vi.mock('@main/live/recovery/controller', () => ({
  recoverySources: () => Promise.resolve(null),
  RecoveryController: class {
    constructor(options: unknown) {
      mocks.recoveryOptions.push(options);
    }
    start = mocks.recoveryStart;
  },
}));
vi.mock('@main/live/recovery/channels', () => ({
  registerRecoveryChannels: (port: unknown) => {
    mocks.recoveryPorts.push(port);
    return mocks.recoveryChannelsStop;
  },
}));
vi.mock('@main/macros/register', () => ({
  registerMacros: (context: unknown) => {
    mocks.macroContexts.push(context);
    return {dispose: mocks.macrosStop, startFresh: mocks.macrosStartFresh};
  },
}));
vi.mock('@main/outputs/audio', () => ({
  registerAudioOutput: (context: unknown) => {
    mocks.audioContexts.push(context);
    return mocks.audioStop;
  },
}));
vi.mock('@main/live/overlays/overlays', () => ({
  startOverlays: (context: unknown) => {
    mocks.overlayContexts.push(context);
    return mocks.overlaysStop;
  },
}));
vi.mock('@main/live/item/themeOutput', () => ({
  registerThemeOutput: (context: unknown) => {
    mocks.themeOutputContexts.push(context);
    return mocks.themeOutputStop;
  },
}));
vi.mock('@main/media/analysis', () => ({
  startMediaAnalysis: (options: unknown) => {
    mocks.analysisOptions.push(options);
    return mocks.analysis;
  },
}));
vi.mock('@main/media/register', () => ({
  registerMediaBackend: (context: MediaBackendRegistration) => {
    mocks.mediaBackendContexts.push(context);
    return mocks.mediaBackendStop;
  },
}));
vi.mock('@main/store/content/revealSong', () => ({
  registerSongReveal: () => () => undefined,
}));
vi.mock('@main/import/text/registerTextImport', () => ({
  registerTextImport: (context: unknown) => {
    mocks.textImportContexts.push(context);
    return mocks.textImportStop;
  },
}));
vi.mock('@main/import/powerpoint/registerPowerPoint', () => ({
  registerPowerPointImport: (context: unknown) => {
    mocks.powerpointImportContexts.push(context);
    return mocks.powerpointImportStop;
  },
}));
vi.mock('@main/windows/controlClose', () => ({
  registerControlClose: (context: unknown) => {
    mocks.closeContexts.push(context);
    return {confirmClose: mocks.confirmClose, dispose: mocks.closeStop};
  },
}));
vi.mock('@main/application/launchAtLogin', () => ({
  loginItemsAllowed: () => false,
  registerLaunchAtLogin: vi.fn(() => () => undefined),
}));
vi.mock('@main/store/locations/locationsChannels', () => ({
  registerLibraryLocations: vi.fn(() => () => undefined),
}));
vi.mock('@main/store/settings/uiZoom', () => ({
  registerUiZoom: vi.fn(() => {
    mocks.order.push('UI zoom');
    return mocks.zoom;
  }),
}));
vi.mock('@main/uiState/register', () => ({
  registerUiState: vi.fn(() => {
    mocks.order.push('ui state');
    return {dispose: mocks.uiDispose};
  }),
}));
vi.mock('@main/soak', () => ({
  deferSoakScenario: (_ready: Promise<unknown>, start: () => () => void) =>
    start(),
  prepareSoakGarbageCollection: () => undefined,
  registerSoakRecorder: (_log: unknown, sources: unknown) => {
    mocks.soakSources.push(sources);
    return mocks.soakStop;
  },
  registerSoakScenario: (
    _log: unknown,
    dispatch: (command: LiveCommand) => void,
  ) => {
    mocks.scenarioDispatch.current = dispatch;
    return mocks.scenarioStop;
  },
}));
vi.mock('@main/store/locations/appConfigFile', () => ({
  openAppConfig: vi.fn(() => {
    mocks.order.push('app.json');
    return mocks.appConfigGate.promise.then(() => mocks.appConfig);
  }),
}));
vi.mock('@main/store/register', () => ({
  registerStore: (options: unknown) => {
    mocks.order.push('data store');
    mocks.storeOptions.push(options);
    return {
      songs: Promise.resolve(null),
      content: Promise.resolve(null),
      settings: mocks.settings,
      dispose: mocks.storeDispose,
      savePending: mocks.storeSavePending,
      findMediaFile: mocks.findMediaFile,
      mediaRoots: mocks.mediaRoots,
    };
  },
}));
vi.mock('@main/live/channels', () => ({
  registerLiveChannels: () => () => undefined,
}));
vi.mock('@main/windows/windowChannels', () => ({
  registerWindowChannels: () => () => undefined,
}));
vi.mock('@main/base/windowLog', () => ({
  registerWindowLog: () => () => undefined,
}));
vi.mock('@main/base/problemFeed', () => ({
  registerProblemFeed: (context: unknown) => {
    mocks.problemContexts.push(context);
    return {feed: mocks.problemFeed, dispose: mocks.problemsStop};
  },
}));
vi.mock('@main/outputs/start', () => ({
  startOutputs: (context: {readonly store: LiveStore}) => {
    mocks.outputContexts.push(context);
    return {stop: mocks.outputsStop, frameRates: mocks.frameRates};
  },
}));
vi.mock('@main/outputs/health/playbackProblems', () => ({
  registerPlaybackProblems: () => ({
    board: mocks.playbackProblems,
    stop: mocks.playbackProblemsStop,
  }),
}));
vi.mock('@main/windows/mediaProtocol', () => ({
  serveMedia: (options: MediaHandlerOptions) => {
    mocks.mediaOptions.push(options);
    return () => undefined;
  },
}));
vi.mock('@main/windows/control', () => ({
  createControlWindow: (
    _log: unknown,
    _mode: unknown,
    zoom: {readonly onOpen?: () => void},
  ) => {
    mocks.zoomForControl.push(zoom);
    mocks.order.push('control window');
    const win = Object.assign(new EventEmitter(), mocks.controlWindow, {
      webContents: Object.assign(new EventEmitter(), {
        isDestroyed: () => false,
        send: () => undefined,
      }),
    });
    mocks.opened.control = win;
    return win;
  },
}));
vi.mock('@main/windows/splash', () => ({
  createSplash: () => mocks.splash,
  LaunchBar: class {
    advance = mocks.barAdvance;
    end = mocks.barEnd;
  },
}));

export async function startMain(): Promise<
  EventEmitter & {webContents: EventEmitter}
> {
  const before = new Set(process.listeners('uncaughtException'));
  const beforeRejections = new Set(process.listeners('unhandledRejection'));
  onTestFinished(() => {
    for (const listener of process.listeners('uncaughtException')) {
      if (!before.has(listener)) process.off('uncaughtException', listener);
    }
    for (const listener of process.listeners('unhandledRejection')) {
      if (!beforeRejections.has(listener)) {
        process.off('unhandledRejection', listener);
      }
    }
  });
  vi.resetModules();
  await import('@main/index');
  // NOTE(0913vision): Main starts asynchronously after its dynamic import;
  // a one-second polling timeout can leave startup running into the next test.
  await vi.waitFor(
    () => {
      expect(mocks.opened.control).not.toBeNull();
      expect(mocks.updateContexts).toHaveLength(1);
    },
    {timeout: ENTRY_TEST_TIMEOUT_MS - 5000},
  );
  const control = mocks.opened.control;
  if (
    !(control instanceof EventEmitter) ||
    !('webContents' in control) ||
    !(control.webContents instanceof EventEmitter)
  ) {
    throw new Error('no control window');
  }
  return Object.assign(control, {webContents: control.webContents});
}

/** A control window opens, in the order they were created. */
export function opens(index: number): void {
  mocks.zoomForControl[index]?.onOpen?.();
}

export function deferred(): {promise: Promise<void>; resolve: () => void} {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return {promise, resolve};
}

beforeEach(async () => {
  mocks.splash.isDestroyed.mockReset().mockReturnValue(false);
  mocks.splash.close.mockReset();
  mocks.splash.once.mockReset().mockImplementation((_event, callback) => {
    queueMicrotask(callback);
  });
  mocks.barAdvance.mockReset();
  mocks.barEnd.mockReset();
  mocks.electron.dialog.showErrorBox.mockReset();
  mocks.electron.protocol.handle.mockClear();
  mocks.electron.protocol.unhandle.mockClear();
  mocks.updateContexts.length = 0;
  mocks.updateStop.mockClear();
  mocks.remoteContexts.length = 0;
  mocks.remoteStop.mockClear();
  mocks.screensWindowContexts.length = 0;
  mocks.screensWindowStop.mockClear();
  mocks.screensWindowClose.mockReset().mockResolvedValue(true);
  mocks.electron.app.getPath.mockReturnValue(await makeTempDir());
  mocks.electron.app.quit.mockReset();
  mocks.electron.app.releaseSingleInstanceLock.mockClear();
  mocks.electron.app.isPackaged = true;
  mocks.controlWindow.restore.mockClear();
  mocks.controlWindow.focus.mockClear();
  mocks.order.length = 0;
  mocks.overlayContexts.length = 0;
  mocks.audioContexts.length = 0;
  mocks.audioStop.mockReset();
  mocks.themeOutputContexts.length = 0;
  mocks.themeOutputStop.mockReset();
  mocks.recovery.crashed = false;
  mocks.recovery.markQuitting.mockReset();
  mocks.recovery.cleanExit.mockReset();
  mocks.recordOptions.length = 0;
  mocks.writers.length = 0;
  mocks.recoveryOptions.length = 0;
  mocks.recoveryStart.mockReset().mockResolvedValue(undefined);
  mocks.recoveryPorts.length = 0;
  mocks.recoveryChannelsStop.mockReset();
  mocks.macrosStartFresh.mockReset();
  mocks.recordStart.mockReset();
  mocks.recordStop.mockReset();
  mocks.recordSettled.mockReset();
  mocks.recordPersistOutputs.mockReset().mockResolvedValue(true);
  mocks.macroContexts.length = 0;
  mocks.macrosStop.mockReset();
  mocks.overlaysStop.mockReset();
  mocks.textImportContexts.length = 0;
  mocks.textImportStop.mockReset();
  mocks.powerpointImportContexts.length = 0;
  mocks.powerpointImportStop.mockReset();
  mocks.bibleContexts.length = 0;
  mocks.bibleStop.mockReset();
  mocks.scoreVisionStop.mockReset();
  mocks.fontContexts.length = 0;
  mocks.fontsStop.mockReset();
  mocks.mediaBackendContexts.length = 0;
  mocks.mediaBackendStop.mockReset();
  mocks.analysisOptions.length = 0;
  mocks.analysis.dispose.mockReset();
  mocks.closeContexts.length = 0;
  mocks.confirmClose.mockReset().mockResolvedValue(true);
  mocks.closeStop.mockReset();
  mocks.problemContexts.length = 0;
  mocks.problemsStop.mockReset();
  mocks.playbackProblemsStop.mockReset();
  mocks.appHandlers.clear();
  mocks.electron.powerMonitor.on.mockClear();
  mocks.electron.powerMonitor.off.mockClear();
  mocks.opened.control = null;
  mocks.uiDispose.mockReset();
  mocks.zoom.attachControl.mockReset();
  mocks.zoom.dispose.mockReset();
  mocks.zoomForControl.length = 0;
  mocks.soakStop.mockReset();
  mocks.soakSources.length = 0;
  mocks.scenarioStop.mockReset();
  mocks.scenarioDispatch.current = null;
  mocks.outputsStop.mockReset();
  mocks.outputContexts.length = 0;
  mocks.storeDispose.mockReset();
  mocks.storeSavePending.mockReset().mockResolvedValue(true);
  mocks.appConfigGate.promise = Promise.resolve();
  mocks.appConfig.flush.mockReset();
  mocks.appConfig.savePending.mockReset().mockImplementation(async () => {
    await mocks.appConfig.flush();
    return true;
  });
  mocks.storeOptions.length = 0;
  mocks.mediaOptions.length = 0;
});

export function launchAgain(): void {
  for (const handler of mocks.appHandlers.get('second-instance') ?? []) {
    handler();
  }
}

export function beforeQuit(): {prevented: boolean} {
  const event = {
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  for (const handler of mocks.appHandlers.get('before-quit') ?? []) {
    handler(event);
  }
  return event;
}

export {mocks};
