import {mainStall} from '../../base/mainStall';
import {cp, mkdir, readdir, realpath, rename, rm, stat} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {ioFailureDetails} from '@core/common/ioFailure';
import type {Result} from '@core/common/result';
import type {Preferences} from '@core/schema/app/preferences';
import {
  isTemporaryFileName,
  type WriteProblem,
} from '../../base/files/atomicWrite';
import {isMissingFile} from '../../base/files/fsErrors';
import {
  dataFileFolders,
  FOLDER_NAMES,
  isInside,
  type DataLocations,
} from '../locations/locations';
import {HELD_FOLDER_NAME} from './heldDeletions';

const PARTIAL_SUFFIX = '.partial';
const KEEP_LIMITS = {min: 1, max: 365} as const;
const BACKUP_NAME = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})$/;

/** A finished backup, and the old backups it couldn't delete. */
export interface BackupDone {
  readonly folder: string;
  readonly problems: readonly WriteProblem[];
}

/**
 * Why a backup did not run: automatic backup is off, a service is on screen, one is
 * done today, or one is running.
 */
export type BackupSkipReason =
  'closing' | 'auto-off' | 'output-on' | 'done-today' | 'running';

/** What a request for a backup did. */
export type BackupOutcome =
  | {readonly kind: 'done'; readonly backup: BackupDone}
  | {readonly kind: 'skipped'; readonly reason: BackupSkipReason}
  | {readonly kind: 'failed'; readonly problem: WriteProblem};

interface BackupFolders {
  readonly complete: readonly string[];
  readonly partial: readonly string[];
}

/**
 * One backup: the data folders, how many backups to keep, the time, and the
 * development folder that nothing may leave.
 */
export interface BackupRun {
  readonly locations: DataLocations;
  /** How many backups to keep, 보관; clamped to 1 to 365. */
  readonly keep: number;
  readonly now: Date;
  /** The `LLP_USER_DATA` folder that nothing copied may lead out of, or `null`. */
  readonly developmentFolder: string | null;
}

/**
 * What the backups use: the data folders, the development folder, the backup
 * preferences, whether a service is on screen, and optionally the clock and the gate
 * shared by all backups.
 */
export interface BackupsOptions {
  readonly locations: DataLocations;
  /** The `LLP_USER_DATA` folder that nothing copied may lead out of, or `null`. */
  readonly developmentFolder: string | null;
  /** 자동 백업 and 보관 from 환경설정, read when a backup starts. */
  readonly preferences: () => Preferences['backup'];
  readonly isServiceOnScreen: () => boolean;
  readonly now?: () => Date;
  readonly signal?: AbortSignal;
  /** The gate shared with every other backup; the app's own by default. */
  readonly gate?: BackupGate;
}

/**
 * Owns "a backup is running" for the whole app, so the daily backup and
 * 지금 백업 never copy into the backup location at once.
 */
export class BackupGate {
  private active = false;
  private readonly listeners = new Set<() => void>();
  private readonly completed = new Set<() => void>();

  subscribeCompleted(listener: () => void): () => void {
    this.completed.add(listener);
    return () => {
      this.completed.delete(listener);
    };
  }

  complete(): void {
    for (const listener of [...this.completed]) listener();
  }
  get running(): boolean {
    return this.active;
  }

  /** Takes the gate; false when a backup already holds it. */
  enter(): boolean {
    if (this.active) return false;
    this.active = true;
    this.notify();
    return true;
  }

  leave(): void {
    this.active = false;
    this.notify();
  }

  /** Calls the listener whenever the gate opens or closes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** The gate every `Backups` shares unless a test gives its own. */
export const backupGate = new BackupGate();

/**
 * Starts backups one at a time, and never while a service is on screen, because
 * backups don't run during a service.
 */
export class Backups {
  private readonly now: () => Date;

  constructor(private readonly options: BackupsOptions) {
    this.now = options.now ?? (() => new Date());
  }

  /**
   * The automatic backup: once a day, when 자동 백업 is on and no service is
   * on screen. A failure waits for the next
   * launch or 지금 백업 instead of retrying.
   */
  async atLaunchOrNewDay(): Promise<BackupOutcome> {
    if (this.options.signal?.aborted) {
      return {kind: 'skipped', reason: 'closing'};
    }
    if (!this.options.preferences().auto) {
      return {kind: 'skipped', reason: 'auto-off'};
    }
    const lastBackup = await lastBackupTime(this.options.locations.backups);
    if (!lastBackup.ok) {
      return {kind: 'failed', problem: lastBackup.error};
    }
    if (lastBackup.value !== null && isSameDay(lastBackup.value, this.now())) {
      return {kind: 'skipped', reason: 'done-today'};
    }
    if (this.options.signal?.aborted) {
      return {kind: 'skipped', reason: 'closing'};
    }
    if (!this.options.preferences().auto) {
      return {kind: 'skipped', reason: 'auto-off'};
    }
    return this.run();
  }

  /** 지금 백업: a backup now, unless a service is on screen. */
  backUpNow(): Promise<BackupOutcome> {
    return this.run();
  }

  private async run(): Promise<BackupOutcome> {
    if (this.options.isServiceOnScreen()) {
      return {kind: 'skipped', reason: 'output-on'};
    }
    const gate = this.options.gate ?? backupGate;
    if (!gate.enter()) {
      return {kind: 'skipped', reason: 'running'};
    }
    const finish = mainStall.busy('backup');
    try {
      const backup = await runBackup({
        locations: this.options.locations,
        keep: this.options.preferences().keep,
        now: this.now(),
        developmentFolder: this.options.developmentFolder,
      });
      if (backup.ok) gate.complete();
      return backup.ok
        ? {kind: 'done', backup: backup.value}
        : {kind: 'failed', problem: backup.error};
    } finally {
      finish();
      gate.leave();
    }
  }
}

/**
 * Copies the songs, 예배 순서, 템플릿, and settings folders into a new backup
 * folder named after the local time, then deletes the oldest backups past
 * `keep`. The copy goes into `<time>.partial` first and is renamed once
 * complete, so a backup cut off halfway never counts. Media files are left out
 * because of their size. In development, a link that leads outside
 * `LLP_USER_DATA` fails the backup. Never throws.
 */
export async function runBackup({
  locations,
  keep,
  now,
  developmentFolder,
}: BackupRun): Promise<Result<BackupDone, WriteProblem>> {
  const folder = join(locations.backups, backupFolderName(now));
  const partial = `${folder}${PARTIAL_SUFFIX}`;
  const staged = await createStaging(folder, partial);
  if (!staged.ok) {
    return staged;
  }
  try {
    await copyDataFolders(locations, partial, developmentFolder);
    await rename(partial, folder);
  } catch (error: unknown) {
    return {ok: false, error: await failedBackup(folder, partial, error)};
  }
  const problems = await deleteOldBackups(locations.backups, keep);
  return {ok: true, value: {folder, problems}};
}

/**
 * The time of the newest complete backup in a folder, from its name, or
 * `null` when there is none. Nothing else records it, so `app.json` keeps a
 * single writer.
 */
export async function lastBackupTime(
  backupsFolder: string,
): Promise<Result<Date | null, WriteProblem>> {
  const folders = await backupFolders(backupsFolder);
  if (!folders.ok) {
    return folders;
  }
  const newest = folders.value.complete.at(-1);
  return {ok: true, value: newest === undefined ? null : backupTime(newest)};
}

/**
 * A backup folder's name: the local time as `YYYY-MM-DD HHmmss`, so names
 * sort in time order (spec 02, "Automatic backup").
 */
export function backupFolderName(time: Date): string {
  const date = [time.getFullYear(), time.getMonth() + 1, time.getDate()];
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()];
  return `${date.map(twoDigits).join('-')}_${clock.map(twoDigits).join('')}`;
}

// NOTE(0913vision): The staging folder is created, never taken over, so a file
// or a link already at its name fails the backup and is left as it is. Only a
// staging folder this run created is ever removed.
async function createStaging(
  folder: string,
  partial: string,
): Promise<Result<void, WriteProblem>> {
  try {
    await mkdir(dirname(folder), {recursive: true});
    await mkdir(partial);
    return {ok: true, value: undefined};
  } catch (error: unknown) {
    return {
      ok: false,
      error: {
        file: folder,
        message: messageOf(error),
        ...ioFailureDetails(error),
      },
    };
  }
}

async function copyDataFolders(
  locations: DataLocations,
  target: string,
  developmentFolder: string | null,
): Promise<void> {
  const allowed = await copyFilter(developmentFolder);
  for (const name of dataFileFolders) {
    await copyFolder(
      locations[name],
      join(target, FOLDER_NAMES[name]),
      allowed,
    );
  }
}

// NOTE(0913vision): A write's temporary file is never copied: a leftover of a
// cut-off write, or a write running now, isn't data, even when the launch
// cleanup leaves it because it is fresh. Links are copied as what they point
// to, so in development the real path of every file and folder is checked
// against `LLP_USER_DATA` before it is copied; a link under 곡 that leads to
// real data fails the backup.
async function copyFilter(
  developmentFolder: string | null,
): Promise<(source: string) => Promise<boolean>> {
  const root =
    developmentFolder === null ? null : await realpath(developmentFolder);
  return async source => {
    if (
      isTemporaryFileName(basename(source)) ||
      basename(source) === HELD_FOLDER_NAME
    ) {
      return false;
    }
    if (root !== null && !isInside(await realpath(source), root)) {
      throw new Error(`Refused: ${source} leads outside LLP_USER_DATA`);
    }
    return true;
  };
}

// NOTE(0913vision): Links are copied as what they point to, so a backup never
// depends on the data it backs up. Only a source folder that doesn't exist,
// such as 템플릿 before the first 템플릿, is skipped; any other failure fails the
// backup, so an incomplete one never counts.
async function copyFolder(
  source: string,
  target: string,
  allowed: (source: string) => Promise<boolean>,
): Promise<void> {
  if (!(await isExistingFolder(source))) {
    return;
  }
  await cp(source, target, {
    recursive: true,
    dereference: true,
    errorOnExist: true,
    force: false,
    preserveTimestamps: true,
    filter: allowed,
  });
}

async function isExistingFolder(path: string): Promise<boolean> {
  try {
    const stats = await stat(path);
    if (!stats.isDirectory()) {
      throw new Error(`Expected a folder: ${path}`);
    }
    return true;
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return false;
    }
    throw error;
  }
}

async function failedBackup(
  folder: string,
  partial: string,
  error: unknown,
): Promise<WriteProblem> {
  const problem = {
    file: folder,
    message: messageOf(error),
    ...ioFailureDetails(error),
  };
  try {
    await rm(partial, {recursive: true, force: true});
    return problem;
  } catch (cleanupError: unknown) {
    const cleanup = `${partial} was left behind: ${messageOf(cleanupError)}`;
    return {...problem, message: `${problem.message}; ${cleanup}`};
  }
}

async function deleteOldBackups(
  backupsFolder: string,
  keep: number,
): Promise<readonly WriteProblem[]> {
  const folders = await backupFolders(backupsFolder);
  if (!folders.ok) {
    return [folders.error];
  }
  const {complete, partial} = folders.value;
  const extra = complete.slice(
    0,
    Math.max(0, complete.length - keepCount(keep)),
  );
  const problems: WriteProblem[] = [];
  for (const name of [...extra, ...partial]) {
    const folder = join(backupsFolder, name);
    try {
      await rm(folder, {recursive: true, force: true});
    } catch (error: unknown) {
      problems.push({file: folder, message: messageOf(error)});
    }
  }
  return problems;
}

// NOTE(0913vision): Only real folders whose names this module writes count, so
// a file, a link, or a folder the operator put in the backup location is never
// read as a backup or deleted. Every leftover `.partial` is from a backup cut
// off earlier, because backups run one at a time.
export async function backupFolders(
  backupsFolder: string,
): Promise<Result<BackupFolders, WriteProblem>> {
  try {
    const folders = (await readdir(backupsFolder, {withFileTypes: true}))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort();
    return {
      ok: true,
      value: {
        complete: folders.filter(isBackupName),
        partial: folders.filter(isPartialName),
      },
    };
  } catch (error: unknown) {
    return isMissingFile(error)
      ? {ok: true, value: {complete: [], partial: []}}
      : {
          ok: false,
          error: {
            file: backupsFolder,
            message: messageOf(error),
            ...ioFailureDetails(error),
          },
        };
  }
}

function keepCount(keep: number): number {
  const whole = Number.isFinite(keep) ? Math.floor(keep) : KEEP_LIMITS.min;
  return Math.min(KEEP_LIMITS.max, Math.max(KEEP_LIMITS.min, whole));
}

function isBackupName(name: string): boolean {
  const time = backupTime(name);
  return time !== null && backupFolderName(time) === name;
}

function isPartialName(name: string): boolean {
  return (
    name.endsWith(PARTIAL_SUFFIX) &&
    isBackupName(name.slice(0, -PARTIAL_SUFFIX.length))
  );
}

// NOTE(0913vision): A date and time without an offset is local time, which is
// how the name was written. A name like 2026-13-40 makes an invalid date, and a
// valid date that doesn't write back to the same name is refused by
// `isBackupName`.
export function backupTime(name: string): Date | null {
  if (!BACKUP_NAME.test(name)) {
    return null;
  }
  const time = new Date(name.replace(BACKUP_NAME, '$1-$2-$3T$4:$5:$6'));
  return Number.isNaN(time.getTime()) ? null : time;
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
