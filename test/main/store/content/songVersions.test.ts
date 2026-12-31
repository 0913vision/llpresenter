import {expect, it, vi} from 'vitest';
import {basename, join} from 'node:path';
import {open, readFile} from 'node:fs/promises';
import {createSongId} from '@core/schema/common/ids';
import type {AppProblem} from '@core/schema/app/appProblem';
import {lyricsSlide} from '@fixtures/core/slides';
import {
  ask,
  developmentContext,
  mockLog,
  mockProblems,
  register,
} from '@fixtures/main/store/registerFixtures';
import {writeJson} from '@fixtures/main/store/testFiles';
import {libraryEndpoints} from '@contracts/ipc/library';
import {
  DATA_FOLDER_NAME,
  BACKUP_FOLDER_NAME,
} from '@main/store/locations/locations';
import {copyName} from '@main/store/files/recoveryCopies';
import {backupFolderName} from '@main/store/files/backup';

vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {...actual, open: vi.fn(actual.open)};
});

async function setup(score?: true) {
  const context = await developmentContext();
  const root = join(context.appDataFolder, DATA_FOLDER_NAME);
  const songId = createSongId('00000000-0000-4000-8000-000000000001');
  const song = {
    format: 'llsong',
    schemaVersion: 2,
    id: songId,
    title: 'Current',
    slides: [lyricsSlide(1, 'Invented words')],
    ...(score && {score}),
  };
  const file = join(root, score ? 'Scores' : 'Songs', `${songId}.llsong`);
  const copies = join(root, '.recovery', 'song', songId);
  const log = mockLog();
  const problems = mockProblems();
  await writeJson(file, song);
  const request = (kind: string, key?: string) =>
    ask(libraryEndpoints.versions.channel, {kind, songId, ...(key && {key})});
  return {
    song,
    file,
    copies,
    log,
    request,
    problems,
    start: () => register(log, {...context, problems}),
    backups: join(root, '..', BACKUP_FOLDER_NAME),
  };
}

it('finds a moved song by ID, omits adjacent duplicates and skips broken copies', async () => {
  const {song, file, copies, log, request, start, backups} = await setup();
  const time = new Date(2026, 11, 27, 14, 5);
  const backup = backupFolderName(time);
  const older = {...song, title: 'Earlier'};
  const key = copyName(time.getTime() + 1000);
  await writeJson(join(copies, copyName(time.getTime() + 3000)), song);
  await writeJson(join(copies, copyName(time.getTime() + 2000)), '{');
  await writeJson(join(copies, key), older);
  await writeJson(join(backups, backup, 'Songs', 'Old', basename(file)), older);
  await writeJson(
    join(backups, backup, 'Songs', 'Other', 'unrelated.llsong'),
    '{',
  );
  const first = backupFolderName(new Date(time.getTime() - 1000));
  await writeJson(join(backups, first, 'Songs', 'Old', basename(file)), {
    ...older,
    title: 'First',
  });
  const before = await readFile(file);
  await start();
  expect(await request('list')).toMatchObject({
    kind: 'list',
    versions: [
      {key, count: 1},
      {key: first, count: 1},
    ],
  });
  expect(
    log.warn.mock.calls.filter(
      ([message]) => message === 'Skipped unreadable document version',
    ),
  ).toHaveLength(1);
  expect(await request('read', backup)).toMatchObject({
    kind: 'read',
    song: older,
  });
  expect(await request('read', copyName(0))).toEqual({kind: 'failed'});
  expect(
    vi
      .mocked(open)
      .mock.calls.some(([path]) => String(path).endsWith('unrelated.llsong')),
  ).toBe(false);
  expect(await readFile(file)).toEqual(before);
});

it('limits score history to the newest 200 candidates', async () => {
  const {song, copies, request, start} = await setup(true);
  for (let i = 0; i <= 200; i++) {
    await writeJson(join(copies, copyName(i)), {...song, title: String(i)});
  }
  await start();
  const result = await request('list');
  expect(result).toHaveProperty('versions.length', 200);
  expect(result).toHaveProperty('versions.0.key', copyName(200));
  expect(await request('read', copyName(0))).toEqual({kind: 'failed'});
});

it.each([undefined, true] as const)(
  'offers the matching daily backup for a damaged library file with score %s',
  async score => {
    const {song, file, backups, request, start, problems} = await setup(score);
    const key = backupFolderName(new Date(2026, 11, 27, 14, 5));
    await writeJson(
      join(backups, key, score ? 'Scores' : 'Songs', basename(file)),
      song,
    );
    await writeJson(file, '{');
    const skipped = Promise.withResolvers<AppProblem>();
    problems.push.mockImplementation((problem: AppProblem) => {
      if (problem.kind === 'file-skipped') skipped.resolve(problem);
    });
    await start();
    expect(await skipped.promise).toMatchObject({
      backup: {kind: score ? 'score' : 'song', id: song.id},
    });
    expect(await request('list')).toMatchObject({
      kind: 'list',
      versions: [{key}],
    });
    expect(await request('read', key)).toMatchObject({kind: 'read', song});
  },
);
