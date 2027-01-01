import {expect, it} from 'vitest';
import {join} from 'node:path';
import {readFile, readdir} from 'node:fs/promises';
import {createThemeId} from '@core/schema/common/ids';
import type {AppProblem} from '@core/schema/app/appProblem';
import {BUILT_IN_THEME_IDS} from '@core/theme/builtIn/ids';
import {builtIn} from '@fixtures/core/themeOutput';
import {
  ask,
  developmentContext,
  mockLog,
  mockProblems,
  register,
} from '@fixtures/main/store/registerFixtures';
import {writeJson} from '@fixtures/main/store/testFiles';
import {libraryEndpoints} from '@contracts/ipc/library';
import {settingsEndpoints} from '@contracts/ipc/settings';
import {
  DATA_FOLDER_NAME,
  BACKUP_FOLDER_NAME,
} from '@main/store/locations/locations';
import {copyName} from '@main/store/files/recoveryCopies';
import {backupFolderName} from '@main/store/files/backup';

async function setup() {
  const context = await developmentContext();
  const root = join(context.appDataFolder, DATA_FOLDER_NAME);
  const themeId = createThemeId('00000000-0000-4000-8000-000000000701');
  const theme = {
    ...builtIn(BUILT_IN_THEME_IDS.lyrics),
    id: themeId,
    name: 'Evening',
  };
  const folder = join(root, 'Settings', 'themes');
  const filename = `${themeId}.lltheme`;
  const file = join(folder, filename);
  const copies = join(root, '.recovery', 'theme', themeId);
  const backups = join(root, '..', BACKUP_FOLDER_NAME);
  const problems = mockProblems();
  await writeJson(file, '{broken');
  const request = (kind: string, key?: string) =>
    ask(libraryEndpoints.themeVersions.channel, {
      kind,
      themeId,
      ...(key && {key}),
    });
  const start = async (count = 1) => {
    const skipped = Promise.withResolvers<AppProblem[]>();
    const files: AppProblem[] = [];
    problems.push.mockImplementation((problem: AppProblem) => {
      if (problem.kind === 'file-skipped') files.push(problem);
      if (files.length === count) skipped.resolve(files);
    });
    await register(mockLog(), {...context, problems});
    return skipped.promise;
  };
  return {theme, folder, filename, file, copies, backups, request, start};
}

it('names a broken theme from the newest readable edit and restores its ID while preserving the original bytes', async () => {
  const {theme, folder, file, copies, request, start} = await setup();
  const key = copyName(1000);
  await writeJson(join(copies, key), theme);
  await writeJson(join(copies, copyName(2000)), '{');
  expect(await start()).toMatchObject([
    {name: theme.name, backup: {kind: 'theme', id: theme.id}},
  ]);
  expect(await readFile(file, 'utf8')).toBe('{broken');
  expect(await request('list')).toMatchObject({
    kind: 'list',
    versions: [{key}],
  });
  expect(await request('read', key)).toMatchObject({kind: 'read', theme});
  expect(await request('restore', key)).toEqual({kind: 'restore'});
  const settings = await ask(settingsEndpoints.get.channel, {name: 'themes'});
  expect(settings).toHaveProperty(
    'value.themes',
    expect.arrayContaining([theme]),
  );
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(theme);
  const preserved = (await readdir(folder)).filter(name =>
    name.startsWith(`${theme.id}.broken-`),
  );
  expect(preserved).toHaveLength(1);
  const [copy] = preserved;
  if (!copy) throw new Error('Missing preserved theme');
  expect(await readFile(join(folder, copy), 'utf8')).toBe('{broken');
  expect(await request('restore', key)).toEqual({kind: 'failed'});
});

it('uses a newer full backup and keeps the filename of a second broken theme without a matching copy', async () => {
  const {theme, folder, filename, copies, backups, request, start} =
    await setup();
  const key = backupFolderName(new Date(2026, 11, 27, 14, 5));
  await writeJson(join(copies, copyName(1000)), {...theme, name: 'Older'});
  await writeJson(join(backups, key, 'Settings', 'themes', filename), theme);
  const other = '00000000-0000-4000-8000-000000000702';
  await writeJson(join(folder, `${other}.lltheme`), '{');
  await writeJson(
    join(backups, key, 'Settings', 'themes', `${other}.lltheme`),
    theme,
  );
  const problems = await start(2);
  expect(problems).toContainEqual(
    expect.objectContaining({
      name: theme.name,
      backup: {kind: 'theme', id: theme.id},
    }),
  );
  const missing = problems.find(
    problem => 'name' in problem && problem.name === `${other}.lltheme`,
  );
  expect(missing).toBeDefined();
  expect(missing).not.toHaveProperty('backup');
  expect(await request('restore', key)).toEqual({kind: 'restore'});
});
