import {readdir, readFile, rename, unlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import {RecoveryCopies} from '@main/store/files/recoveryCopies';

const MINUTE_MS = 60 * 1000;
const START = Date.UTC(2026, 9, 25, 10, 0, 0);

async function setUp(keep = 30, interval?: number) {
  const folder = await makeTempDir();
  const file = join(folder, 'song.llsong');
  const recovery = join(folder, '.recovery');
  let now = START;
  let auto = true;
  const copies = new RecoveryCopies({
    folder: recovery,
    keep: () => keep,
    auto: () => auto,
    intervalMinutes: () => interval,
    now: () => now,
  });
  const target = {file, kind: 'song', id: 'song-1'};
  const copyFolder = join(recovery, 'song', 'song-1');
  return {
    file,
    copies,
    target,
    copyFolder,
    setAuto: (enabled: boolean) => {
      auto = enabled;
    },
    setIntervalMinutes: (minutes: number) => {
      interval = minutes;
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('RecoveryCopies', () => {
  it('does not treat a throttled save as recovery after a final copy fails', async () => {
    const {file, copies, target, copyFolder, advance} = await setUp();
    await writeFile(file, 'version 1');
    await copies.keepPrevious(target);
    advance(1000);
    await rename(copyFolder, `${copyFolder}.held`);
    await writeFile(copyFolder, 'blocked directory');
    expect((await copies.keepBeforeDelete(target)).ok).toBe(false);
    expect((await copies.keepPrevious(target)).ok).toBe(false);
    await unlink(copyFolder);
    await rename(`${copyFolder}.held`, copyFolder);
    expect((await copies.keepPrevious(target)).ok).toBe(true);
    expect(await readdir(copyFolder)).toHaveLength(2);
  });
  it('keeps the previous version under its kind and id, named by time', async () => {
    const {file, copies, target, copyFolder} = await setUp();
    await writeFile(file, 'version 1');

    expect(await copies.keepPrevious(target)).toEqual({
      ok: true,
      value: undefined,
    });

    expect(await readdir(copyFolder)).toEqual([
      '2026-10-25T10-00-00.000Z.json',
    ]);
    expect(
      await readFile(join(copyFolder, '2026-10-25T10-00-00.000Z.json'), 'utf8'),
    ).toBe('version 1');
  });

  it('needs no copy of a file that does not exist yet', async () => {
    const {copies, target, copyFolder} = await setUp();

    expect((await copies.keepPrevious(target)).ok).toBe(true);
    expect(await readdir(copyFolder)).toEqual([]);
  });

  it.each([
    [1, 1],
    [10, 10],
    [60, 60],
    [undefined, 10],
    [0, 10],
    [1.5, 10],
    [61, 10],
  ] as const)(
    'uses %s minutes as a %s-minute interval',
    async (minutes, expected) => {
      const {file, copies, target, copyFolder, advance} = await setUp(
        30,
        minutes,
      );
      await writeFile(file, 'version 1');

      await copies.keepPrevious(target);
      advance(expected * MINUTE_MS - 1);
      await copies.keepPrevious(target);
      expect(await readdir(copyFolder)).toHaveLength(1);

      advance(1);
      await copies.keepPrevious(target);
      expect(await readdir(copyFolder)).toHaveLength(2);
    },
  );

  it('skips editing backups while automatic backup is off but still copies before deletion', async () => {
    const {file, copies, target, copyFolder, setAuto, advance} = await setUp();
    await writeFile(file, 'version 1');
    setAuto(false);
    expect((await copies.keepPrevious(target)).ok).toBe(true);
    await copies.keepBeforeDelete(target);
    expect(await readdir(copyFolder)).toHaveLength(1);
    setAuto(true);
    advance(10 * MINUTE_MS);
    await copies.keepPrevious(target);
    expect(await readdir(copyFolder)).toHaveLength(2);
  });

  it('uses the changed interval on the next save', async () => {
    const {file, copies, target, copyFolder, advance, setIntervalMinutes} =
      await setUp(30, 60);
    await writeFile(file, 'version 1');
    await copies.keepPrevious(target);
    advance(MINUTE_MS);
    setIntervalMinutes(1);
    await copies.keepPrevious(target);
    expect(await readdir(copyFolder)).toHaveLength(2);
  });

  it('deletes the oldest copies past the count to keep', async () => {
    const {file, copies, target, copyFolder, advance} = await setUp(2);
    for (const version of ['1', '2', '3']) {
      await writeFile(file, `version ${version}`);
      await copies.keepPrevious(target);
      advance(10 * MINUTE_MS);
    }

    const left = (await readdir(copyFolder)).sort();

    expect(left).toEqual([
      '2026-10-25T10-10-00.000Z.json',
      '2026-10-25T10-20-00.000Z.json',
    ]);
  });

  it('keeps at most 100 copies whatever the count says', async () => {
    const {file, copies, target, copyFolder, advance} = await setUp(1000);
    for (let version = 0; version < 102; version++) {
      await writeFile(file, `version ${version}`);
      await copies.keepPrevious(target);
      advance(10 * MINUTE_MS);
    }

    expect(await readdir(copyFolder)).toHaveLength(100);
  });

  it('reports a copy it cannot make', async () => {
    const folder = await makeTempDir();
    const blocker = join(folder, 'blocker');
    await writeFile(blocker, 'a file where the recovery folder should be');
    const file = join(folder, 'song.llsong');
    await writeFile(file, 'version 1');
    const copies = new RecoveryCopies({folder: blocker, keep: () => 10});

    const result = await copies.keepPrevious({file, kind: 'song', id: 'x'});

    expect(result.ok ? undefined : result.error.file).toBe(file);
  });
});
