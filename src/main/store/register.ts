import {appEndpoints} from '@contracts/ipc/app';
import type {IoFailureKind} from '@core/common/ioFailure';
import {
  backupFailedProblem,
  type AppProblem,
} from '@core/schema/app/appProblem';
import type {EditResult} from '@core/schema/services/contentEdit';
import type {
  LabelRename,
  SettingsEdit,
} from '@core/schema/app/settingsDocuments';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import {app, shell} from 'electron';
import {IpcHost} from '../base/ipcHost';
import {
  NO_LAUNCH,
  type LaunchTracker,
  type OnProgress,
} from '../base/launchTracker';
import type {Logger} from '../base/log';
import type {ProblemFeed} from '../base/problemFeed';
import type {AppConfigFile} from './locations/appConfigFile';
import {registerContentChannels} from './content/contentChannels';
import type {LibraryScanResult} from '@core/schema/songs/libraryScan';
import {LibraryFolderSync} from './content/libraryFolderSync';
import {ContentStore} from './content/contentStore';
import {
  loadStore,
  type AppConfigView,
  type LoadedStore,
  type StoreContext,
} from './locations/fileStore';
import {registerLibrarySong} from './content/librarySong';
import {type LocationContext} from './locations/locations';
import type {MediaBackendPort} from './media/mediaBackend';
import {registerMediaChannels} from './media/mediaChannels';
import {LoadingMediaLibrary} from './media/mediaLibrary';
import {openMediaStore} from './media/mediaLoader';
import {SUNDAY_PICTURES} from './pictures/bundledPictures';
import type {MediaStore} from './media/mediaStore';
import {
  openContent,
  type OpenedContent,
  type SongFeed,
} from './content/openContent';
import {SaveFailures} from './files/saveFailures';
import {registerSaveProblems} from './files/saveProblems';
import {backupGate} from './files/backup';
import {registerServiceChannels} from './content/serviceChannels';
import {
  createSettingsAccess,
  type SettingsAccess,
} from './settings/settingsAccess';
import {registerSettingsChannels} from './settings/settingsChannels';
import {
  openSettingsStore,
  type SettingsProblemListener,
  type SettingsStore,
} from './settings/settingsStore';
import {SkippedFiles, startSkippedFileProblems} from './files/skippedFiles';
import {orderedProblems, logLoadedStore, upkeepAtLaunch} from './storeUpkeep';
import {defaultPreferences} from '@core/schema/app/preferences';
import {HeldDeletions, trashFor} from './files/heldDeletions';

/**
 * What the data store registers with: the log, the app config, the problem
 * feed, whether a service is on screen, and optional hooks for launch and service
 * changes.
 */
export interface StoreRegistration {
  readonly log: Logger;
  readonly launchIdle?: Promise<boolean>;
  readonly waitForBackupRetry?: (signal: AbortSignal) => Promise<boolean>;
  readonly mediaInUse?: ((id: string) => boolean) | undefined;
  readonly isServiceOnScreen: () => boolean;
  readonly onServiceChanged?: () => void;
  /** `app.json`, opened once at launch with `openAppConfig`. */
  readonly appConfig: AppConfigView &
    Pick<AppConfigFile, 'setLastServiceId' | 'flush' | 'savePending'>;
  /** Where the data folders default to. Electron's folders by default. */
  readonly context?: () => LocationContext;
  /** The app's problem cards, which list and push the waiting saves. */
  readonly problems: ProblemFeed;
  /** Follows what is read at launch. */
  readonly launch?: LaunchTracker;
}

/** What the main process wiring uses of the data store. */
export interface DataStore extends SettingsAccess {
  /** Flushes every store without disposing it and reports failed writes explicitly. */
  readonly savePending: () => Promise<boolean>;
  readonly content: Promise<ContentStore | null>;
  /** The songs of the 라이브러리, once the data is read. */
  readonly songs: Promise<SongFeed | null>;
  readonly libraryScan: Promise<LibraryScanResult>;
  readonly settings: Promise<SettingsReader | null>;
  /** Applies a whole-file settings edit, for the few modules that write a setting. */
  readonly applySettingsEdit: (edit: SettingsEdit) => Promise<EditResult>;
  readonly media: Promise<MediaStore | null>;
  readonly mediaBackend: MediaBackendPort;
  readonly subscribeSettingsProblems: (
    listener: SettingsProblemListener,
  ) => () => void;
  /**
   * Removes the handlers and resolves once the daily backup has ended and
   * every change that waits is saved, so quitting never cuts a backup off or
   * loses an edit.
   */
  readonly dispose: () => Promise<void>;
  /**
   * The file of user media or a bundled theme picture, once the data is read,
   * or `null` when the ID is unknown.
   */
  readonly findMediaFile: (mediaId: string) => Promise<string | null>;
  /** The folders media files may come from; none before the data is read. */
  readonly mediaRoots: () => readonly string[];
}

/**
 * Reads the data at launch, answers `service:get` with the open 예배 순서 and
 * pushes it again when it changes, answers content and normalized-preferences
 * reads, finds media files by id, and then schedules daily backups. A
 * window that asks before the data is read waits for it. Never throws: a failure, or a
 * data folder that a link leads outside `LLP_USER_DATA`, is logged, and the
 * service answer is `null` and preferences fall back to their defaults.
 */
export function registerStore({
  log,
  launchIdle,
  waitForBackupRetry,
  isServiceOnScreen,
  mediaInUse,
  onServiceChanged,
  appConfig,
  context = electronLocationContext,
  problems,
  launch = NO_LAUNCH,
}: StoreRegistration): DataStore {
  const ipc = new IpcHost(log);
  const saveFailures = new SaveFailures({log});
  const removeSaveProblems = registerSaveProblems(saveFailures, problems, log);
  const skippedFiles = new SkippedFiles(log);
  const removeSkippedFiles = problems.addStanding(() => skippedFiles.list());
  const lastServiceId = appConfig.lastServiceId;
  const stores = openStores({
    problems,
    skippedFiles,
    mediaInUse,
    context,
    appConfig,
    log,
    launch,
    saveFailures,
  });
  const {loading, held, settings, media, opened, libraryScan} = stores;
  const mediaChannels = registerMediaChannels(media, log);
  const settingsChannels = registerSettingsChannels(settings, log, edit =>
    renameLabelOnceRead(stores, edit),
  );
  const stopSkippedFiles = startSkippedFileProblems({
    skipped: skippedFiles,
    sources: {
      settings: settingsChannels.subscribe,
      content: loading.then(store =>
        store === null ? [] : orderedProblems(store, lastServiceId),
      ),
      recover: async file => (await opened)?.content.skippedBackup(file),
    },
    announce: problem => problems.push(problem),
    log,
  });
  const settingsAccess = createSettingsAccess(settings, log);
  const serviceChannels = registerServiceChannels(opened, appConfig, {
    log,
    onServiceChanged,
  });
  const removeContentChannels = registerContentChannels(contentOf(opened), log);
  const removeLibrarySong = registerLibrarySong(
    opened.then(ready => ready?.library ?? null),
    log,
  );
  const backupCard = trackBackupProblem(problems);
  const upkeepStore = Promise.all([loading, settings]).then(([store, ready]) =>
    store === null
      ? null
      : {
          ...store,
          get preferences() {
            return ready?.preferences() ?? defaultPreferences;
          },
        },
  );
  const stopUpkeep = new AbortController();
  let follower: LibraryFolderSync | undefined;
  if (launchIdle) {
    Promise.all([opened, launchIdle])
      .then(([ready, idle]) => {
        if (!ready || !idle || stopUpkeep.signal.aborted) return;
        const {content} = ready;
        content.startFollowing();
        follower = new LibraryFolderSync({
          roots: content.bundleLocations,
          log,
          revision: () => content.libraryRevision,
          apply: (files, folders, state) =>
            content.followLibrary(files, folders, state),
        });
        follower.start();
      })
      .catch((error: unknown) =>
        log.warn('Could not start following the library', error),
      );
  }
  const upkeep = upkeepAtLaunch(upkeepStore, isServiceOnScreen, {
    log,
    ...(launchIdle === undefined ? {} : {launchIdle}),
    signal: stopUpkeep.signal,
    waitForBackupRetry,
    onBackupFailed: backupCard.failed,
    sweepDeleted: folders => held.sweep(folders),
  });
  const mediaLibrary = new LoadingMediaLibrary(
    media.then(store => (store === null ? null : {media: store})),
    SUNDAY_PICTURES,
  );
  const savePending = (): Promise<boolean> =>
    savePendingEdits(stores, {appConfig, saveFailures, log});
  ipc.query(appEndpoints.savePending, savePending);
  return {
    savePending,
    content: contentOf(opened),
    songs: opened.then(ready => ready?.songs ?? null),
    libraryScan,
    settings,
    applySettingsEdit: edit => applySettingsEditOnceRead(settings, edit),
    media,
    mediaBackend: mediaChannels.port,
    readSettings: settingsAccess.readSettings,
    subscribeSettingsChanges: settingsAccess.subscribeSettingsChanges,
    subscribeSettingsProblems: settingsChannels.subscribe,
    dispose: async () => {
      stopUpkeep.abort();
      await follower?.dispose();
      settingsAccess.dispose();
      const serviceClosing = serviceChannels.dispose();
      const mediaClosing = mediaChannels.dispose();
      await settingsChannels.dispose();
      await serviceClosing;
      await mediaClosing;
      ipc.close();
      removeContentChannels();
      removeLibrarySong();
      await upkeep;
      const ready = await opened;
      ready?.removeSettings();
      ready?.feed.dispose();
      try {
        await ready?.content.flush();
      } finally {
        ready?.content.dispose();
        await held.discard();
        stopSkippedFiles();
        removeSkippedFiles();
        backupCard.dispose();
        removeSaveProblems();
        saveFailures.dispose();
      }
    },
    findMediaFile: mediaLibrary.findFile,
    mediaRoots: mediaLibrary.roots,
  };
}

/**
 * Renames a label in the label list and in every song that uses it, once the
 * settings and the songs are read; refused when either could not be read.
 */
async function renameLabelOnceRead(
  {opened, settings}: OpenedStores,
  edit: LabelRename,
): Promise<EditResult> {
  const [readyContent, readySettings] = await Promise.all([opened, settings]);
  if (readyContent === null || readySettings === null) {
    return {
      ok: false,
      error: {reason: 'not-found', message: 'The label list is unavailable'},
    };
  }
  return readyContent.content.renameLabel(readySettings, edit);
}

/** Applies a settings edit once the settings are read; refused when they could not be. */
async function applySettingsEditOnceRead(
  settings: Promise<SettingsStore | null>,
  edit: SettingsEdit,
): Promise<EditResult> {
  const store = await settings;
  return store === null
    ? {
        ok: false,
        error: {reason: 'not-found', message: 'Settings are unavailable'},
      }
    : store.apply(edit);
}

/** The stores the app reads at launch; each is null when it could not be read. */
interface OpenedStores {
  readonly loading: Promise<LoadedStore | null>;
  readonly libraryScan: Promise<LibraryScanResult>;
  /** The files of deletions, held until the app closes. */
  readonly held: HeldDeletions;
  readonly settings: Promise<SettingsStore | null>;
  readonly media: Promise<MediaStore | null>;
  readonly opened: Promise<OpenedContent | null>;
}

/**
 * Reads the data folder, then the settings, the media list, and the songs and
 * 예배, each after what it needs, following each read on the launch tracker.
 * A store that can't be read is logged and is null.
 */
function openStores({
  problems,
  skippedFiles,
  mediaInUse,
  context,
  appConfig,
  log,
  launch,
  saveFailures,
}: {
  readonly skippedFiles: SkippedFiles;
  readonly problems: ProblemFeed;
  readonly mediaInUse: StoreRegistration['mediaInUse'];
  readonly context: () => LocationContext;
  readonly appConfig: StoreRegistration['appConfig'];
  readonly log: Logger;
  readonly launch: LaunchTracker;
  readonly saveFailures: SaveFailures;
}): OpenedStores {
  const held = new HeldDeletions({
    trash: trashFor(process.env, file => shell.trashItem(file)),
    log,
  });
  const scan = Promise.withResolvers<LibraryScanResult>();
  const loading = launch.track(
    'files',
    readStore(() => ({...context(), appConfig}), log, {
      progress: (done, total) => launch.advance('files', done, total),
      scanned: scan.resolve,
    }),
  );
  const settings = launch.track(
    'settings',
    loading
      .then(store =>
        store === null
          ? null
          : openSettingsStore(store, log, {
              failures: saveFailures,
              onProgress: (done, total) =>
                launch.advance('settings', done, total),
            }),
      )
      .catch((error: unknown) => {
        log.error('could not open app-wide settings', error);
        return null;
      }),
  );
  const media = launch.track(
    'media',
    loading
      .then(async store => {
        if (store === null) return null;
        const readySettings = await settings;
        const opened = await openMediaStore(store, {
          report: problem => problems.report(problem),
          pictures: SUNDAY_PICTURES,
          held,
          inUse: mediaInUse,
          settings: readySettings,
          log,
          failures: saveFailures,
        });
        readySettings?.addProblems(opened.problems);
        return opened.store;
      })
      .catch((error: unknown) => {
        log.error('could not open the media list', error);
        return null;
      }),
  );
  const opened = launch.track(
    'content',
    openContent(loading, log, {
      skipped: skippedFiles,
      settings,
      media,
      failures: saveFailures,
      held,
    }),
  );
  return {loading, held, settings, media, opened, libraryScan: scan.promise};
}

/**
 * The 백업 실패 card: shown when the daily backup fails, and followed by
 * 백업 복구됨 once a later backup completes.
 */
function trackBackupProblem(problems: ProblemFeed): {
  readonly failed: (folder: string, reasonKind?: IoFailureKind) => void;
  readonly dispose: () => void;
} {
  let problem: AppProblem | null = null;
  const stopCompletion = backupGate.subscribeCompleted(() => {
    if (problem === null) return;
    problem = null;
    problems.push({kind: 'backup-recovered'});
  });
  const removeStanding = problems.addStanding(() =>
    problem === null ? [] : [problem],
  );
  return {
    failed: (folder, reasonKind) => {
      problem = backupFailedProblem(folder, reasonKind);
      problems.push(problem);
    },
    dispose: () => {
      removeStanding();
      stopCompletion();
    },
  };
}

/**
 * Saves every edit that waits, in the songs and 예배, the settings, the media
 * list and `app.json`, without closing any store. False when a write failed.
 */
async function savePendingEdits(
  {opened, settings, media}: OpenedStores,
  {
    appConfig,
    saveFailures,
    log,
  }: {
    readonly appConfig: StoreRegistration['appConfig'];
    readonly saveFailures: SaveFailures;
    readonly log: Logger;
  },
): Promise<boolean> {
  try {
    const [ready, readySettings, readyMedia] = await Promise.all([
      opened,
      settings,
      media,
    ]);
    await ready?.content.flush();
    await readySettings?.flush();
    await readyMedia?.flush();
    const configSaved = await appConfig.savePending();
    return configSaved && saveFailures.problems().length === 0;
  } catch (error: unknown) {
    log.error('could not save pending edits before closing', error);
    return false;
  }
}

/** Documents, and the `LLP_USER_DATA` folder if set. */
export function electronLocationContext(): LocationContext {
  const developmentFolder = process.env['LLP_USER_DATA'] ?? '';
  return {
    documents: app.getPath('documents'),
    developmentFolder: developmentFolder === '' ? null : developmentFolder,
  };
}

async function readStore(
  context: () => StoreContext,
  log: Logger,
  {
    progress,
    scanned,
  }: {
    readonly progress: OnProgress;
    readonly scanned: (result: LibraryScanResult) => void;
  },
): Promise<LoadedStore | null> {
  try {
    const loaded = await loadStore(context(), progress, scanned);
    if (!loaded.ok) {
      scanned('failed');
      log.error('refused the data folder', loaded.error);
      return null;
    }
    logLoadedStore(loaded.value, log);
    return loaded.value;
  } catch (error: unknown) {
    scanned('failed');
    log.error('could not read the data folder', error);
    return null;
  }
}

async function contentOf(
  opened: Promise<OpenedContent | null>,
): Promise<ContentStore | null> {
  return (await opened)?.content ?? null;
}
