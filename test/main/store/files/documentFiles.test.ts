import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {makeTempDir} from '@fixtures/tempDir';
import type {Logger} from '@main/base/log';
import {ContentPersistence} from '@main/store/content/contentPersistence';
import {documentFiles} from '@main/store/files/documentFiles';
import {HeldDeletions} from '@main/store/files/heldDeletions';
import {RecoveryCopies} from '@main/store/files/recoveryCopies';
import {Saver} from '@main/store/files/saver';

function mockLog(): Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    flush: () => Promise.resolve(),
  };
}

describe('documentFiles', () => {
  it('keeps the final content before deleting a file that was just autosaved', async () => {
    const folder = await makeTempDir();
    const target = {
      file: join(folder, 'song.llsong'),
      kind: 'song',
      id: 'song-1',
    };
    const recovery = join(folder, 'recovery');
    const copies = new RecoveryCopies({
      folder: recovery,
      keep: () => 10,
      now: () => 0,
    });
    const saver = new Saver({copies, reportCopyProblem: vi.fn()});
    const files = documentFiles({saver, copies, log: mockLog()});
    await writeFile(target.file, 'first content');
    await files.write({target, text: 'last content'});

    expect(await files.remove(target)).toEqual({ok: true, value: undefined});

    await expect(readFile(target.file)).rejects.toMatchObject({code: 'ENOENT'});
    const names = await readdir(join(recovery, target.kind, target.id));
    expect(
      await Promise.all(
        names
          .sort()
          .map(name =>
            readFile(join(recovery, target.kind, target.id, name), 'utf8'),
          ),
      ),
    ).toEqual(['first content', 'last content']);
  });

  it('trashes a deleted file immediately, and takes it back when the document is written there again', async () => {
    const folder = await makeTempDir();
    const target = {
      file: join(folder, 'service.llservice'),
      kind: 'service',
      id: 's-1',
    };
    const copies = new RecoveryCopies({
      folder: join(folder, 'recovery'),
      keep: () => 10,
      now: () => 0,
    });
    const saver = new Saver({copies, reportCopyProblem: vi.fn()});
    const trashed: string[] = [];
    const held = new HeldDeletions({
      trash: file => {
        trashed.push(file);
        return rm(file);
      },
      log: mockLog(),
    });
    const files = documentFiles({saver, copies, log: mockLog(), held});
    await writeFile(target.file, 'service');
    expect(await files.remove(target)).toEqual({ok: true, value: undefined});
    expect(await readdir(folder)).not.toContain('service.llservice');
    await files.write({target, text: 'service again'});
    expect(await readFile(target.file, 'utf8')).toBe('service again');
    await held.discard();
    expect(trashed).toEqual([target.file]);
    expect(await files.remove(target)).toEqual({ok: true, value: undefined});
    await held.discard();
    expect(trashed).toEqual([target.file, target.file]);
  });

  it('waits for an in-flight save before copying and deleting', async () => {
    const folder = await makeTempDir();
    const target = {
      file: join(folder, 'song.llsong'),
      kind: 'song',
      id: 'song-1',
    };
    let release = (): void => undefined;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const copies = new RecoveryCopies({
      folder: join(folder, 'recovery'),
      keep: () => 10,
    });
    const saver = new Saver({
      copies,
      reportCopyProblem: vi.fn(),
      writeText: async (file, text) => {
        await gate;
        await writeFile(file, text);
        return {ok: true, value: undefined};
      },
    });
    const files = documentFiles({saver, copies, log: mockLog()});
    const saving = files.write({target, text: 'last content'});
    const deleting = files.remove(target);
    release();

    await Promise.all([saving, deleting]);

    await expect(readFile(target.file)).rejects.toMatchObject({code: 'ENOENT'});
    const recovery = join(folder, 'recovery', target.kind, target.id);
    const [name = ''] = await readdir(recovery);
    expect(await readFile(join(recovery, name), 'utf8')).toBe('last content');
  });

  it('preserves a regular file after a recovery failure and retries its deletion', async () => {
    const folder = await makeTempDir();
    const target = {
      file: join(folder, 'song.llsong'),
      kind: 'song',
      id: 'song-1',
    };
    const recovery = join(folder, 'recovery');
    await writeFile(target.file, 'last content');
    await writeFile(recovery, 'blocks the recovery folder');
    const log = mockLog();
    const copies = new RecoveryCopies({folder: recovery, keep: () => 10});
    const saver = new Saver({copies, reportCopyProblem: vi.fn()});
    const persistence = new ContentPersistence(
      documentFiles({saver, copies, log}),
      log,
    );

    expect(await persistence.remove(target)).toMatchObject({
      ok: false,
      error: {file: target.file},
    });
    expect(await readFile(target.file, 'utf8')).toBe('last content');
    expect(log.warn).toHaveBeenCalledWith(
      'could not keep a recovery copy',
      expect.objectContaining({file: target.file}),
    );

    await rm(recovery);
    await persistence.flush();

    await expect(readFile(target.file)).rejects.toMatchObject({code: 'ENOENT'});
    const folderOfCopies = join(recovery, target.kind, target.id);
    const [name = ''] = await readdir(folderOfCopies);
    expect(await readFile(join(folderOfCopies, name), 'utf8')).toBe(
      'last content',
    );
  });

  it('returns a deletion failure when the recovery succeeds but the file cannot be removed', async () => {
    const folder = await makeTempDir();
    const file = join(folder, 'a-directory');
    await mkdir(file);
    const log = mockLog();
    const copies = {
      keepBeforeDelete: vi
        .fn<RecoveryCopies['keepBeforeDelete']>()
        .mockResolvedValue({ok: true, value: undefined}),
    };
    const saver = new Saver({
      copies: {keepPrevious: vi.fn()},
      reportCopyProblem: vi.fn(),
    });
    const files = documentFiles({saver, copies, log});

    expect(
      await files.remove({file, kind: 'song', id: 'song-1'}),
    ).toMatchObject({ok: false, error: {file}});
    expect(log.warn).not.toHaveBeenCalled();
  });
});
