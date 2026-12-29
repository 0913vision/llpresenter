import {pastDocument} from '@fixtures/core/serviceList';
import {copyName} from '@main/store/files/recoveryCopies';
import {
  ask,
  askForService,
  byName,
  developmentContext,
  disposers,
  electron,
  mockLog,
  mockProblems,
  register,
} from '@fixtures/main/store/registerFixtures';
import {settingsEndpoints} from '@contracts/ipc/settings';
import type {AppProblem} from '@core/schema/app/appProblem';
import {readdir, rm, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {openAppConfig} from '@main/store/locations/appConfigFile';
import {DATA_FOLDER_NAME} from '@main/store/locations/locations';
import {electronLocationContext, registerStore} from '@main/store/register';
import {writeJson, itemId} from '@fixtures/main/store/testFiles';

describe('registerStore', () => {
  it('warns once about a broken app.json, naming the file and the field', async () => {
    const context = await developmentContext();
    await writeJson(join(context.appDataFolder, 'app.json'), {
      format: 'llapp',
      schemaVersion: 1,
      layout: {normal: {left: 'wide'}},
    });
    const log = mockLog();
    await register(log, context);

    await askForService();

    expect(log.warn.mock.calls).toEqual([
      [
        'app.json is broken, so the app keeps it as it is and never writes over it',
        expect.objectContaining({
          file: join(context.appDataFolder, 'app.json'),
          field: 'layout.normal.left',
        }),
      ],
    ]);
  });

  it('lists and pushes the files skipped at startup, settings and content, once each', async () => {
    const context = await developmentContext();
    const root = join(context.appDataFolder, DATA_FOLDER_NAME);
    await writeJson(join(root, 'Songs', 'broken.llsong'), '{"format": ');
    await writeJson(join(root, 'Settings', 'themes.json'), '{broken themes');
    const sources: Array<() => readonly AppProblem[]> = [];
    const push = vi.fn<(problem: AppProblem) => void>();
    const store = registerStore({
      problems: {
        report: vi.fn(),
        push,
        addStanding: source => {
          sources.push(source);
          return () => undefined;
        },
      },
      log: mockLog(),
      isServiceOnScreen: () => false,
      appConfig: await openAppConfig({
        file: join(context.appDataFolder, 'app.json'),
        log: mockLog(),
      }),
      context: () => ({
        developmentFolder: context.developmentFolder,
        documents: context.documents,
      }),
    });
    disposers.push(store.dispose);
    await askForService();
    await ask(settingsEndpoints.get.channel, {name: 'themes'});
    const skipped = (): readonly AppProblem[] =>
      sources
        .flatMap(source => source())
        .filter(problem => problem.kind === 'file-skipped');
    const expected = [
      expect.objectContaining({
        kind: 'file-skipped',
        name: 'broken.llsong',
        reasonKind: 'invalid-content',
      }),
      expect.objectContaining({
        kind: 'file-skipped',
        name: 'themes.json',
        reasonKind: 'invalid-content',
      }),
    ];

    await vi.waitFor(() =>
      expect([...skipped()].sort(byName)).toEqual(expected),
    );
    expect(push.mock.calls.map(([problem]) => problem).sort(byName)).toEqual(
      [...skipped()].sort(byName),
    );
    expect(
      new Set(
        skipped().map(problem => ('fileId' in problem ? problem.fileId : 0)),
      ).size,
    ).toBe(2);
  });

  it('logs a data folder that a junction leads outside and answers null', async () => {
    const context = await developmentContext();
    const outside = await makeTempDir();
    const link = join(context.appDataFolder, DATA_FOLDER_NAME);
    await symlink(outside, link, 'junction');
    onTestFinished(() => rm(link, {force: true}));
    const log = mockLog();
    await register(log, context);

    expect(await askForService()).toBeNull();
    expect(log.error).toHaveBeenCalledWith(
      'refused the data folder',
      expect.objectContaining({field: 'dataRoot'}),
    );
    expect(log.info).not.toHaveBeenCalled();
  });

  it('backs up once the data is read, and dispose waits for the backup', async () => {
    const context = await developmentContext();
    const log = mockLog();
    const {dispose} = await register(log, context);

    await askForService();
    await dispose();

    const backups = await readdir(
      join(context.appDataFolder, 'LoveLightBackups'),
    );
    expect(backups).toHaveLength(1);
    expect(log.info.mock.calls.map(([message]) => message)).toContain(
      'backed up the data',
    );
  });

  it('logs a failure to find the data and answers null', async () => {
    const log = mockLog();
    const appConfig = await openAppConfig({
      file: join(await makeTempDir(), 'app.json'),
      log,
    });
    const store = registerStore({
      problems: mockProblems(),
      log,
      isServiceOnScreen: () => false,
      appConfig,
      context: () => {
        throw new Error('no documents folder');
      },
    });
    disposers.push(store.dispose);

    expect(await askForService()).toBeNull();
    expect(log.error).toHaveBeenCalledWith(
      'could not read the data folder',
      expect.any(Error),
    );
    expect(await ask(settingsEndpoints.preferences.channel)).toMatchObject({
      show: {atLastSlide: 'stop'},
    });
  });
});

describe('electronLocationContext', () => {
  it('uses the folders Electron gives and LLP_USER_DATA', () => {
    electron.paths.set('userData', join('C:', 'data', 'app'));
    electron.paths.set('documents', join('C:', 'data', 'documents'));
    vi.stubEnv('LLP_USER_DATA', join('C:', 'data', 'app'));

    expect(electronLocationContext()).toEqual({
      documents: join('C:', 'data', 'documents'),
      developmentFolder: join('C:', 'data', 'app'),
    });
  });

  it('has no development folder when LLP_USER_DATA is unset or empty', () => {
    vi.stubEnv('LLP_USER_DATA', undefined);
    expect(electronLocationContext().developmentFolder).toBeNull();

    vi.stubEnv('LLP_USER_DATA', '');
    expect(electronLocationContext().developmentFolder).toBeNull();
  });
});

it('prioritizes the last service and uses the newest readable name, falling back to the filename', async () => {
  const context = await developmentContext();
  const root = join(context.appDataFolder, DATA_FOLDER_NAME);
  const id = pastDocument.service.id;
  const other = itemId(1);
  const song = itemId(2);
  await writeJson(join(context.appDataFolder, 'app.json'), {
    format: 'llapp',
    schemaVersion: 1,
    lastServiceId: id,
  });
  for (const serviceId of [other, id]) {
    await writeJson(join(root, 'Services', `${serviceId}.llservice`), '{');
  }
  await writeJson(join(root, 'Songs', `${song}.llsong`), '{');
  const folder = join(root, '.recovery', 'service', id);
  await writeJson(join(folder, copyName(0)), pastDocument.service);
  await writeJson(join(folder, copyName(1000)), {
    ...pastDocument.service,
    name: 'New name',
  });
  await writeJson(join(folder, copyName(2000)), '{');
  const published = Promise.withResolvers<undefined>();
  const problems = {
    ...mockProblems(),
    push: vi.fn<(problem: AppProblem) => void>(() => {
      if (problems.push.mock.calls.length === 3) published.resolve(undefined);
    }),
  };
  const log = mockLog();
  const store = registerStore({
    problems,
    log,
    isServiceOnScreen: () => false,
    appConfig: await openAppConfig({
      file: join(context.appDataFolder, 'app.json'),
      log,
    }),
    context: () => context,
  });
  disposers.push(store.dispose);
  await published.promise;
  expect(problems.push).toHaveBeenCalledTimes(3);
  expect(problems.push.mock.calls.map(([problem]) => problem)).toMatchObject([
    {
      name: 'New name',
      backup: {kind: 'service', id},
      reasonKind: 'invalid-content',
    },
    {name: `${other}.llservice`},
    {name: `${song}.llsong`},
  ]);
});
