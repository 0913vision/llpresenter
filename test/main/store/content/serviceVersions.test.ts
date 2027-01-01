import {parseService} from '@core/schema/services/service';
import type {AppProblem} from '@core/schema/app/appProblem';
import {expect, it} from 'vitest';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {
  ask,
  developmentContext,
  mockLog,
  mockProblems,
  register,
} from '@fixtures/main/store/registerFixtures';
import {writeJson, itemId} from '@fixtures/main/store/testFiles';
import {pastDocument} from '@fixtures/core/serviceList';
import {serviceEndpoints} from '@contracts/ipc/service';
import {
  DATA_FOLDER_NAME,
  BACKUP_FOLDER_NAME,
} from '@main/store/locations/locations';
import {copyName} from '@main/store/files/recoveryCopies';
import {backupFolderName} from '@main/store/files/backup';

async function setup() {
  const context = await developmentContext();
  const root = join(context.appDataFolder, DATA_FOLDER_NAME);
  const current = {...pastDocument.service, order: []};
  const serviceId = current.id;
  const file = join(root, 'Services', `${serviceId}.llservice`);
  const copies = join(root, '.recovery', 'service', serviceId);
  await writeJson(file, current);
  await writeJson(join(context.appDataFolder, 'app.json'), {
    format: 'llapp',
    schemaVersion: 1,
    lastServiceId: serviceId,
  });
  const log = mockLog();
  const problems = mockProblems();
  const request = (kind: string, key?: string) =>
    ask(serviceEndpoints.versions.channel, {
      kind,
      serviceId,
      ...(key ? {key} : {}),
    });
  return {
    current,
    file,
    root,
    copies,
    log,
    request,
    problems,
    start: () => register(log, {...context, problems}),
  };
}

it('lists distinct readable versions across both sources and copies with fresh IDs and a unique name', async () => {
  const {current, file, root, copies, log, request, start} = await setup();
  const time = new Date(2026, 11, 27, 14, 5);
  const backup = backupFolderName(time);
  const older = copyName(time.getTime() - 1000);
  const original = pastDocument.service;
  await writeJson(join(copies, copyName(time.getTime() + 3000)), current);
  await writeJson(join(copies, copyName(time.getTime() + 2000)), '{');
  await writeJson(join(copies, copyName(time.getTime() + 1000)), original);
  await writeJson(
    join(
      root,
      '..',
      BACKUP_FOLDER_NAME,
      backup,
      'Services',
      `${current.id}.llservice`,
    ),
    original,
  );
  await writeJson(join(copies, older), {...original, name: 'Earlier'});
  await writeJson(join(root, 'Services', `${itemId(98)}.llservice`), {
    ...current,
    id: itemId(98),
    name: `${current.name} (12월 27일 14:05)`,
  });
  const before = await readFile(file);
  await start();
  expect(await request('list')).toMatchObject({
    kind: 'list',
    versions: [{key: copyName(time.getTime() + 1000)}, {key: older}],
  });
  expect(log.warn).toHaveBeenCalled();
  expect(await request('read', copyName(0))).toEqual({kind: 'failed'});
  expect(await request('copy', '../other')).toEqual({kind: 'failed'});
  expect(await request('read', backup)).toMatchObject({
    kind: 'read',
    copyName: `${current.name} (12월 27일 14:05) 복사본`,
  });
  const result = await request('copy', backup);
  expect(result).toMatchObject({kind: 'copy'});
  if (!result || typeof result !== 'object' || !('id' in result)) {
    throw new Error('Missing copy');
  }
  expect(result.id).not.toBe(current.id);
  const saved = parseService(
    await readFile(
      join(root, 'Services', `${String(result.id)}.llservice`),
      'utf8',
    ),
    'copy',
  );
  if (!saved.ok) throw new Error('Invalid copy');
  expect(saved.value.data).toMatchObject({
    name: `${current.name} (12월 27일 14:05) 복사본`,
  });
  expect(saved.value.data.order[0]?.id).not.toBe(original.order[0]?.id);
  expect(await readFile(file)).toEqual(before);
});

it('limits the search to the newest 200 files', async () => {
  const {current, copies, request, start} = await setup();
  for (let index = 0; index <= 200; index++) {
    await writeJson(join(copies, copyName(index)), {
      ...current,
      name: String(index),
    });
  }
  await start();
  const result = await request('list');
  expect(result).toHaveProperty('versions.0', {
    key: copyName(200),
    time: 200,
    count: 0,
    backup: false,
  });
  expect(result).toHaveProperty('versions.length', 200);
  expect(await request('read', copyName(0))).toEqual({kind: 'failed'});
});

it('opens a readable older copy of a skipped service without replacing its file', async () => {
  const {current, file, copies, request, start, problems} = await setup();
  const key = copyName(0);
  await writeJson(file, '{');
  await writeJson(join(copies, key), current);
  await writeJson(join(copies, copyName(1000)), '{');
  const skipped = Promise.withResolvers<AppProblem>();
  problems.push.mockImplementation((problem: AppProblem) => {
    if (problem.kind === 'file-skipped') skipped.resolve(problem);
  });
  await start();
  expect(await skipped.promise).toMatchObject({
    backup: {kind: 'service', id: current.id},
  });
  expect(await request('list')).toMatchObject({
    kind: 'list',
    versions: [{key}],
  });
  expect(await request('copy', key)).toMatchObject({kind: 'copy'});
  expect(await readFile(file, 'utf8')).toBe('{');
});
