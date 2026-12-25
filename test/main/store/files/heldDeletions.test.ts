import {
  stat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import {join} from 'node:path';
import {expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {
  HELD_FOLDER_NAME,
  HeldDeletions,
  trashFor,
} from '@main/store/files/heldDeletions';

it('uses unlink only for the explicit test setting', async () => {
  const folder = await makeTempDir();
  const file = join(folder, 'test.llsong');
  await writeFile(file, 'test');
  const trash = vi.fn<(file: string) => Promise<void>>();
  const env = {LLP_TEST_TRASH: 'remove'};
  const remove = trashFor(env, trash);
  env.LLP_TEST_TRASH = 'other';
  await remove(file);
  expect(await readdir(folder)).toEqual([]);
  expect(trash).not.toHaveBeenCalled();
  expect(trashFor(env, trash)).toBe(trash);
  expect(trashFor({}, trash)).toBe(trash);
});

async function setup(refuse = false): Promise<{
  folder: string;
  file: string;
  trashed: string[];
  held: HeldDeletions;
  log: ReturnType<typeof recordingLogger>;
}> {
  const folder = await makeTempDir();
  const file = join(folder, 'song.llsong');
  await writeFile(file, 'deleted song');
  const trashed: string[] = [];
  const log = recordingLogger();
  const trash = vi.fn(async (path: string) => {
    if (refuse) throw new Error('Recycle Bin unavailable');
    trashed.push(`${path} = ${await readFile(path, 'utf8')}`);
    await rm(path);
  });
  return {folder, file, trashed, log, held: new HeldDeletions({trash, log})};
}

it('trashes a deleted file immediately, and puts it back on 실행 취소', async () => {
  const {folder, file, held, trashed} = await setup();
  const original = await stat(file);
  await held.hold(file);
  expect(trashed).toEqual([`${file} = deleted song`]);
  expect(await readdir(folder)).toEqual([HELD_FOLDER_NAME]);
  await held.restore(file);
  expect((await stat(file)).ino).toBe(original.ino);
  expect(await readFile(file, 'utf8')).toBe('deleted song');
  expect(await readdir(folder)).toEqual(['song.llsong']);
  await held.hold(file);
  await held.discard();
  expect(trashed).toEqual([`${file} = deleted song`, `${file} = deleted song`]);
});

it('removes the undo link without trashing again at close', async () => {
  const {folder, file, held, trashed} = await setup();
  await held.hold(file);
  await held.discard();
  expect(trashed).toEqual([`${file} = deleted song`]);
  expect(await readdir(folder)).toEqual([]);
});

it('leaves a refused file in place for close', async () => {
  const {file, held, log} = await setup(true);
  await held.hold(file);
  expect(await readFile(file, 'utf8')).toBe('deleted song');
  expect(held.holds(file)).toBe(true);
  expect(log.messages('warn')).toContain(
    'could not send a deleted file to the recycle bin',
  );
});

it('cleans up a crashed run without trashing the file twice', async () => {
  const {folder, file, held, trashed} = await setup();
  await held.hold(file);
  const restarted = new HeldDeletions({
    trash: () => {
      throw new Error('Unexpected trash call');
    },
    log: recordingLogger(),
  });
  await restarted.sweep([folder]);
  expect(trashed).toEqual([`${file} = deleted song`]);
  expect(await readdir(folder)).toEqual([]);
});

it('sends what a run that did not close left in .deleted to the 휴지통 at the next launch', async () => {
  const {folder, file, held, trashed} = await setup();
  const left = join(folder, HELD_FOLDER_NAME, 'earlier-run');
  await mkdir(left, {recursive: true});
  await rename(file, join(left, 'song.llsong'));
  await held.sweep([folder, join(folder, 'missing')]);
  expect(trashed).toEqual([`${file} = deleted song`]);
  expect(await readdir(folder)).toEqual([]);
});

it('trashes without undo when a link cannot be made', async () => {
  const {folder, file, held, trashed, log} = await setup();
  await writeFile(join(folder, HELD_FOLDER_NAME), 'not a folder');
  expect(await held.hold(file)).toBe('no-undo');
  expect(log.messages('warn')).toHaveLength(1);
  expect(trashed).toEqual([`${file} = deleted song`]);
  expect(held.holds(file)).toBe(false);
});

it('keeps a playing file in place until close', async () => {
  const {file, held, trashed} = await setup();
  await held.hold(file, true);
  expect(await readFile(file, 'utf8')).toBe('deleted song');
  expect(trashed).toEqual([]);
  await held.discard();
  expect(trashed).toEqual([`${file} = deleted song`]);
});

it('leaves a deleted file that is already gone alone', async () => {
  const {folder, held, trashed} = await setup();
  await held.hold(join(folder, 'gone.llsong'));
  await held.discard();
  expect(trashed).toEqual([]);
});
