import {basename, dirname, extname} from 'node:path';
import type {Preferences} from '@core/schema/app/preferences';
import type {FileError} from '@core/schema/common/fileFormat';
import {classifyIoFailure, type IoFailureKind} from '@core/common/ioFailure';
import {settingsNames} from '@core/schema/app/settingsDocuments';
import type {Logger} from '../base/log';
import {waitForQuiet, waitUntil} from './launchIdle';
import {Backups, isSameDay, type BackupOutcome} from './files/backup';
import {SONG_EXTENSION} from './files/songFolders';
import {SERVICE_EXTENSION, type LoadedStore} from './locations/fileStore';
import {dataFileFolders} from './locations/locations';
import {settingsLocation} from './settings/settingsFile';
import {removeStaleTempFiles} from '../base/files/staleTempFiles';

// NOTE(0913vision): A minute bounds the delay after waking without frequent wakeups.
const DAY_CHECK_MS = 60_000;
const MAX_LOGGED_PROBLEMS = 50;

/** The parts of a loaded store that launch upkeep reads. */
type UpkeepStore = Pick<LoadedStore, 'locations' | 'developmentFolder'> & {
  readonly preferences: Pick<Preferences, 'backup'>;
};

/** The parts of a loaded store that the startup log reads. */
type LoggedStore = Pick<
  LoadedStore,
  'locations' | 'problems' | 'openServiceId'
> & {
  readonly songs: {readonly size: number};
  readonly services: {readonly size: number};
};

// NOTE(0913vision): Leftover temporary files go before the backup, so a backup
// never copies them.
/** Where upkeep writes its log, and who hears that the daily backup failed. */
export interface UpkeepReport {
  readonly log: Logger;
  readonly signal: AbortSignal;
  readonly launchIdle?: Promise<boolean>;
  readonly waitForBackupRetry?:
    ((signal: AbortSignal) => Promise<boolean>) | undefined;
  /** Called with the backup folder when the daily backup could not be made. */
  readonly onBackupFailed?:
    ((folder: string, reasonKind?: IoFailureKind) => void) | undefined;
  /** Cleans up deletion links left by a run that did not close. */
  readonly sweepDeleted?:
    ((folders: readonly string[]) => Promise<void>) | undefined;
}

/** Runs startup cleanup once and owns daily backups until store shutdown. */
export async function upkeepAtLaunch(
  loading: Promise<UpkeepStore | null>,
  isServiceOnScreen: () => boolean,
  report: UpkeepReport,
): Promise<void> {
  const {log} = report;
  const store = await loading;
  if (store === null) {
    return;
  }
  if (report.launchIdle !== undefined && !(await report.launchIdle)) return;
  await removeLeftoverTempFiles(store, log);
  await report.sweepDeleted?.([
    ...dataFileFolders.map(name => store.locations[name]),
    store.locations.media,
  ]);
  const backups = new Backups({
    locations: store.locations,
    developmentFolder: store.developmentFolder,
    preferences: () => store.preferences.backup,
    isServiceOnScreen,
    signal: report.signal,
  });
  let checked = await checkDailyBackup(
    backups,
    store.locations.backups,
    report,
  );
  while (await waitForDayCheck(report.signal)) {
    const auto = store.preferences.backup.auto;
    if (!auto || (checked.auto && isSameDay(checked.day, new Date()))) {
      checked.auto = auto;
      continue;
    }
    await waitForQuiet(report.signal);
    checked = await checkDailyBackup(backups, store.locations.backups, report);
  }
}

async function waitForDayCheck(signal: AbortSignal): Promise<boolean> {
  await waitUntil(signal, finish => {
    const timer = setTimeout(finish, DAY_CHECK_MS);
    return () => clearTimeout(timer);
  });
  return !signal.aborted;
}

async function removeLeftoverTempFiles(
  store: UpkeepStore,
  log: Logger,
): Promise<void> {
  for (const name of dataFileFolders) {
    for (const problem of await removeStaleTempFiles(store.locations[name])) {
      log.warn('could not remove a leftover temporary file', problem);
    }
  }
}

function attemptBackup(
  backups: Backups,
  signal: AbortSignal,
): Promise<BackupOutcome> {
  if (signal.aborted) {
    return Promise.resolve({kind: 'skipped', reason: 'closing'});
  }
  return backups.atLaunchOrNewDay();
}

async function checkDailyBackup(
  backups: Backups,
  folder: string,
  {log, onBackupFailed, waitForBackupRetry, signal}: UpkeepReport,
): Promise<{day: Date; auto: boolean}> {
  let day = new Date();
  let auto = true;
  try {
    let outcome = await attemptBackup(backups, signal);
    logBackupOutcome(outcome, log);
    if (
      outcome.kind === 'skipped' &&
      outcome.reason === 'output-on' &&
      !signal.aborted &&
      waitForBackupRetry !== undefined &&
      (await waitForBackupRetry(signal))
    ) {
      day = new Date();
      outcome = await attemptBackup(backups, signal);
      logBackupOutcome(outcome, log);
    }
    auto = outcome.kind !== 'skipped' || outcome.reason !== 'auto-off';
    if (outcome.kind === 'failed') {
      onBackupFailed?.(folder, outcome.problem.reasonKind);
    }
  } catch (error: unknown) {
    log.error('the daily backup failed', error);
    onBackupFailed?.(folder, classifyIoFailure(error));
  }
  return {day, auto};
}

// NOTE(0913vision): The songs, 예배 순서, 템플릿, labels, and preferences files
// skipped at startup; the settings problem feed reports the settings and media
// files.
/**
 * Enumerates existing content startup problems, excluding settings and media
 * reported by their own feeds. It does not log, publish or mutate them.
 */
export function contentProblems(
  store: Pick<LoadedStore, 'locations' | 'problems'>,
): readonly FileError[] {
  return store.problems.filter(
    problem =>
      ![...settingsNames, 'media'].some(
        name => settingsLocation(store.locations, name).file === problem.file,
      ),
  );
}

export function orderedProblems(store: LoadedStore, lastServiceId?: string) {
  const priority = (file: string) => {
    if (
      dirname(file) === store.locations.services &&
      extname(file) === SERVICE_EXTENSION
    ) {
      return basename(file, SERVICE_EXTENSION) === lastServiceId ? 0 : 1;
    }
    return extname(file) === SONG_EXTENSION ? 2 : 3;
  };
  return [...contentProblems(store)].sort(
    (a, b) => priority(a.file) - priority(b.file),
  );
}

/**
 * Logs the existing loaded-store summary and at most 50 content problems plus
 * the remaining count. It does not repair files or publish problem cards.
 */
export function logLoadedStore(store: LoggedStore, log: Logger): void {
  log.info('read the data folder', {
    dataRoot: store.locations.dataRoot,
    songs: store.songs.size,
    services: store.services.size,
    openServiceId: store.openServiceId,
  });
  const problems = contentProblems(store);
  for (const problem of problems.slice(0, MAX_LOGGED_PROBLEMS)) {
    log.warn('skipped a data file or a part of one', problem);
  }
  const unlogged = problems.length - MAX_LOGGED_PROBLEMS;
  if (unlogged > 0) {
    log.warn(`skipped ${unlogged} more data files or parts of them`);
  }
}

function logBackupOutcome(outcome: BackupOutcome, log: Logger): void {
  switch (outcome.kind) {
    case 'done':
      log.info('backed up the data', {folder: outcome.backup.folder});
      for (const problem of outcome.backup.problems) {
        log.warn('could not delete an old backup', problem);
      }
      return;
    case 'skipped':
      log.info('skipped the daily backup', {reason: outcome.reason});
      return;
    case 'failed':
      log.warn('the daily backup failed', outcome.problem);
      return;
  }
}
