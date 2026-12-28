import {resolve} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {FileError} from '@core/schema/common/fileFormat';
import type {BackupOutcome, BackupsOptions} from '@main/store/files/backup';
import {resolveLocations} from '@main/store/locations/locations';
import {settingsLocation} from '@main/store/settings/settingsFile';
import {removeStaleTempFiles} from '@main/base/files/staleTempFiles';
import {
  logLoadedStore,
  upkeepAtLaunch,
  type UpkeepReport,
} from '@main/store/storeUpkeep';
import {LaunchIdle} from '@main/store/launchIdle';
import {recordingLogger} from '@fixtures/main/displays/testing';

const backups = vi.hoisted(() => {
  const state: {
    options: BackupsOptions[];
    outcome: () => Promise<BackupOutcome>;
    order: string[];
  } = {
    options: [],
    outcome: () => Promise.resolve({kind: 'skipped', reason: 'auto-off'}),
    order: [],
  };
  return state;
});

vi.mock('@main/store/files/backup', async () => ({
  ...(await vi.importActual<typeof import('@main/store/files/backup')>(
    '@main/store/files/backup',
  )),
  Backups: class {
    constructor(options: BackupsOptions) {
      backups.options.push(options);
    }
    atLaunchOrNewDay() {
      backups.order.push('backup');
      return backups.outcome();
    }
  },
}));
vi.mock('@main/base/files/staleTempFiles', () => ({
  removeStaleTempFiles: vi.fn(),
}));

const {locations} = resolveLocations(
  {},
  {documents: resolve('/upkeep-tests'), developmentFolder: null},
);

function store() {
  return {
    locations,
    developmentFolder: null,
    preferences: {backup: {auto: true, keep: 7}},
  };
}

function setup(outcome?: () => Promise<BackupOutcome>) {
  backups.options.length = 0;
  backups.order.length = 0;
  if (outcome !== undefined) backups.outcome = outcome;
  vi.mocked(removeStaleTempFiles).mockImplementation(folder => {
    backups.order.push(folder);
    return Promise.resolve([]);
  });
  return recordingLogger();
}

async function launchOnce(
  loading: Parameters<typeof upkeepAtLaunch>[0],
  isServiceOnScreen: () => boolean,
  report: Omit<UpkeepReport, 'signal'>,
) {
  const controller = new AbortController();
  const work = upkeepAtLaunch(loading, isServiceOnScreen, {
    ...report,
    signal: controller.signal,
  });
  await vi.advanceTimersByTimeAsync(0);
  controller.abort();
  await work;
}

describe('upkeepAtLaunch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('rechecks the daily backup once after a service, even if the retry is refused', async () => {
    const log = setup(() =>
      Promise.resolve({kind: 'skipped', reason: 'output-on'}),
    );
    const waitForBackupRetry = vi.fn(() => Promise.resolve(true));
    await launchOnce(Promise.resolve(store()), () => true, {
      log,
      waitForBackupRetry,
    });
    expect(waitForBackupRetry).toHaveBeenCalledOnce();
    expect(backups.order.filter(step => step === 'backup')).toHaveLength(2);
  });

  it('drops the retry at quit and never schedules one for a completed day', async () => {
    const waitForBackupRetry = vi.fn(() => Promise.resolve(false));
    for (const reason of ['output-on', 'done-today'] as const) {
      const log = setup(() => Promise.resolve({kind: 'skipped', reason}));
      await launchOnce(Promise.resolve(store()), () => true, {
        log,
        waitForBackupRetry,
      });
      expect(backups.order.filter(step => step === 'backup')).toHaveLength(1);
    }
    expect(waitForBackupRetry).toHaveBeenCalledOnce();
  });

  it('defers all upkeep to readiness and waits for an already started backup', async () => {
    let release: (ready: boolean) => void = () => undefined;
    const launchIdle = new Promise<boolean>(resolve => {
      release = resolve;
    });
    let finish: (value: BackupOutcome) => void = () => undefined;
    const log = setup(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const done = vi.fn();
    const work = launchOnce(Promise.resolve(store()), () => false, {
      log,
      launchIdle,
    });
    void work.then(done, done);
    await Promise.resolve();
    expect(backups.order).toEqual([]);
    release(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(backups.order).toContain('backup');
    expect(done).not.toHaveBeenCalled();
    finish({kind: 'skipped', reason: 'auto-off'});
    await work;
    expect(done).toHaveBeenCalledOnce();
    backups.outcome = () =>
      Promise.resolve({kind: 'skipped', reason: 'auto-off'});
  });

  it('cancels a deferred backup on early shutdown', async () => {
    const log = setup();
    await launchOnce(Promise.resolve(store()), () => false, {
      log,
      launchIdle: Promise.resolve(false),
    });
    expect(backups.order).toEqual([]);
  });
  it('does nothing without a loaded store', async () => {
    const log = setup();

    await launchOnce(Promise.resolve(null), () => false, {log});

    expect(backups.order).toEqual([]);
  });

  it('removes leftover temporary files in every data folder before the backup', async () => {
    const log = setup();

    await launchOnce(Promise.resolve(store()), () => false, {log});

    expect(backups.order).toEqual([
      locations.songs,
      locations.scores,
      locations.services,
      locations.templates,
      locations.settings,
      'backup',
    ]);
  });

  it('sends what a run that did not close left deleted in the data and media folders to the 휴지통 before the backup', async () => {
    const log = setup();
    const sweepDeleted = vi.fn((folders: readonly string[]) => {
      backups.order.push(`sweep ${folders.join(',')}`);
      return Promise.resolve();
    });

    await launchOnce(Promise.resolve(store()), () => false, {
      log,
      sweepDeleted,
    });

    expect(backups.order.slice(-2)).toEqual([
      `sweep ${[locations.songs, locations.scores, locations.services, locations.templates, locations.settings, locations.media].join(',')}`,
      'backup',
    ]);
  });

  it('logs each temporary file it could not remove and still backs up', async () => {
    const log = setup();
    vi.mocked(removeStaleTempFiles).mockResolvedValueOnce([
      {file: 'a.tmp', message: 'busy'},
    ]);

    await launchOnce(Promise.resolve(store()), () => false, {log});

    expect(log.messages('warn')).toEqual([
      'could not remove a leftover temporary file',
    ]);
    expect(backups.options).toHaveLength(1);
  });

  it('gives the backup the folders, the service check, and the backup preferences', async () => {
    const log = setup();
    const isServiceOnScreen = vi.fn(() => true);

    await launchOnce(Promise.resolve(store()), isServiceOnScreen, {log});

    const [options] = backups.options;
    expect(options).toMatchObject({locations, developmentFolder: null});
    expect(options?.preferences()).toEqual({auto: true, keep: 7});
    expect(options?.isServiceOnScreen()).toBe(true);
  });

  it.each<[BackupOutcome, string, string[]]>([
    [
      {
        kind: 'done',
        backup: {folder: 'backup-1', problems: [{file: 'old', message: 'x'}]},
      },
      'backed up the data',
      ['could not delete an old backup'],
    ],
    [{kind: 'skipped', reason: 'output-on'}, 'skipped the daily backup', []],
    [
      {kind: 'failed', problem: {file: 'copy', message: 'x'}},
      '',
      ['the daily backup failed'],
    ],
  ])('logs the backup outcome %j', async (outcome, info, warnings) => {
    const log = setup(() => Promise.resolve(outcome));

    await launchOnce(Promise.resolve(store()), () => false, {log});

    expect(log.messages('info')).toEqual(info === '' ? [] : [info]);
    expect(log.messages('warn')).toEqual(warnings);
  });

  it('reports the backup folder when the daily backup fails or throws, and not when it works or is skipped', async () => {
    const failed = vi.fn();
    const outcomes: BackupOutcome[] = [
      {kind: 'failed', problem: {file: 'copy', message: 'x'}},
      {kind: 'skipped', reason: 'output-on'},
      {kind: 'done', backup: {folder: 'backup-1', problems: []}},
    ];
    for (const outcome of outcomes) {
      const log = setup(() => Promise.resolve(outcome));
      await launchOnce(Promise.resolve(store()), () => false, {
        log,
        onBackupFailed: failed,
      });
    }
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      locations.backups,
      undefined,
    );

    failed.mockClear();
    const log = setup(() =>
      Promise.reject(Object.assign(new Error('disk'), {code: 'ENOSPC'})),
    );
    await launchOnce(Promise.resolve(store()), () => false, {
      log,
      onBackupFailed: failed,
    });
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      locations.backups,
      'disk-full',
    );
  });

  it('logs a backup that throws as an error', async () => {
    const log = setup(() => Promise.reject(new Error('disk')));

    await launchOnce(Promise.resolve(store()), () => false, {log});

    expect(log.messages('error')).toEqual(['the daily backup failed']);
  });
});

describe('daily backups while the app stays open', () => {
  const minute = 60_000;
  const quiet = 1000;
  let stop: AbortController;
  let idle: LaunchIdle;
  let work: Promise<void>;
  let onScreen: boolean;
  const listeners = new Set<() => void>();

  function turnOutputsOff() {
    onScreen = false;
    for (const listener of listeners) {
      listener();
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 23, 59));
    stop = new AbortController();
    idle = new LaunchIdle();
    work = Promise.resolve();
    onScreen = false;
    listeners.clear();
  });

  afterEach(async () => {
    stop.abort();
    idle.dispose();
    await work;
    vi.useRealTimers();
  });

  async function begin(data = store()) {
    const log = setup(async () => {
      if (!data.preferences.backup.auto) {
        return {kind: 'skipped', reason: 'auto-off'};
      }
      if (onScreen) return {kind: 'skipped', reason: 'output-on'};
      return {kind: 'done', backup: {folder: 'today', problems: []}};
    });
    work = upkeepAtLaunch(Promise.resolve(data), () => onScreen, {
      log,
      signal: stop.signal,
      waitForBackupRetry: signal =>
        idle.waitAfterOutputsOff(
          () => onScreen,
          listener => {
            listeners.add(listener);
            return () => {
              listeners.delete(listener);
            };
          },
          signal,
        ),
    });
    await vi.advanceTimersByTimeAsync(0);
    return log;
  }

  function attempts() {
    return backups.order.filter(step => step === 'backup').length;
  }

  it('waits for quiet on the new local day and leaves the folders alone for the rest of it', async () => {
    await begin();
    await vi.advanceTimersByTimeAsync(minute);
    expect(attempts()).toBe(1);
    await vi.advanceTimersByTimeAsync(quiet + 3 * minute);
    expect(attempts()).toBe(2);
    expect(backups.options).toHaveLength(1);
  });

  it('checks only the current day after two days asleep', async () => {
    await begin();
    vi.setSystemTime(new Date(2026, 11, 30, 12));
    await vi.advanceTimersByTimeAsync(minute + quiet);
    expect(attempts()).toBe(2);
  });

  it('waits for outputs to turn off and for quiet after a new day begins during a service', async () => {
    const log = await begin();
    onScreen = true;
    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(attempts()).toBe(2);
    expect(log.messages('info')).toContain('skipped the daily backup');
    turnOutputsOff();
    await vi.advanceTimersByTimeAsync(quiet - 1);
    expect(attempts()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(attempts()).toBe(3);
  });

  it('checks once when automatic backup is enabled on the same day', async () => {
    vi.setSystemTime(new Date(2026, 11, 28, 12));
    const data = store();
    data.preferences.backup.auto = false;
    await begin(data);
    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(attempts()).toBe(1);
    data.preferences.backup.auto = true;
    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(attempts()).toBe(2);
  });

  it('cancels the new day wait on quit', async () => {
    await begin();
    await vi.advanceTimersByTimeAsync(minute);
    stop.abort();
    await work;
    expect(vi.getTimerCount()).toBe(0);
    expect(attempts()).toBe(1);
  });

  it('releases the output wait when the store closes during a service', async () => {
    onScreen = true;
    await begin();
    stop.abort();
    await work;
    expect(listeners.size).toBe(0);
    turnOutputsOff();
    expect(vi.getTimerCount()).toBe(0);
    expect(attempts()).toBe(1);
  });

  it('counts the retry after midnight for the new day', async () => {
    onScreen = true;
    await begin();
    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(attempts()).toBe(1);
    turnOutputsOff();
    await vi.advanceTimersByTimeAsync(2 * minute);
    expect(attempts()).toBe(2);
  });
});

describe('logLoadedStore', () => {
  function problem(file: string): FileError {
    return {kind: 'json', file, field: '', message: 'Broken JSON'};
  }

  it('logs the summary and at most 50 content problems, counting the rest', () => {
    const log = recordingLogger();
    const problems = Array.from({length: 52}, (_, index) =>
      problem(resolve(locations.songs, `${index}.llsong`)),
    );

    logLoadedStore(
      {
        locations,
        problems,
        openServiceId: null,
        songs: {size: 3},
        services: {size: 1},
      },
      log,
    );

    expect(log.entries[0]).toEqual({
      level: 'info',
      message: 'read the data folder',
      detail: {
        dataRoot: locations.dataRoot,
        songs: 3,
        services: 1,
        openServiceId: null,
      },
    });
    expect(log.messages('warn')).toHaveLength(51);
    expect(log.messages('warn').at(-1)).toBe(
      'skipped 2 more data files or parts of them',
    );
  });

  it('leaves out the settings and media problems that their own feeds report', () => {
    const log = recordingLogger();

    logLoadedStore(
      {
        locations,
        problems: [
          problem(settingsLocation(locations, 'macros').file),
          problem(settingsLocation(locations, 'media').file),
          problem(resolve(locations.songs, 'a.llsong')),
        ],
        openServiceId: null,
        songs: {size: 0},
        services: {size: 0},
      },
      log,
    );

    expect(log.messages('warn')).toEqual([
      'skipped a data file or a part of one',
    ]);
  });
});
