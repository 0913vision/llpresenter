import {mkdir, readdir, readFile, symlink, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {createMediaId} from '@core/schema/common/ids';
import {parseMediaImportJournal} from '@core/schema/media/mediaImportJournal';
import {makeTempDir} from '@fixtures/tempDir';
import {recordingLogger} from '@fixtures/main/displays/testing';
import {EMPTY_MEDIA_LIST} from '@main/store/settings/defaults';
import {
  beginMediaImport,
  finishMediaImport,
  importTemporary,
  recoverMediaImports,
} from '@main/store/media/mediaImportJournal';

const ID = createMediaId('00000000-0000-4000-8000-000000000999');
const journal = {version: 1, mediaId: ID, file: 'copy.png'} as const;

describe('interrupted media import cleanup', () => {
  it('removes only owned unfinished files and is repeatable', async () => {
    const folder = await makeTempDir();
    await beginMediaImport(folder, journal);
    await writeFile(join(folder, journal.file), 'complete unregistered copy');
    await writeFile(importTemporary(folder, journal), 'partial copy');
    await writeFile(join(folder, 'unrelated.png'), 'user file');
    const log = recordingLogger();
    await recoverMediaImports(folder, EMPTY_MEDIA_LIST, log);
    await recoverMediaImports(folder, EMPTY_MEDIA_LIST, log);
    await expect(readFile(join(folder, journal.file))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(
      readFile(importTemporary(folder, journal)),
    ).rejects.toMatchObject({code: 'ENOENT'});
    expect(await readFile(join(folder, 'unrelated.png'), 'utf8')).toBe(
      'user file',
    );
    expect(log.entries).toEqual([]);
  });

  it('protects a registered path even if another ID owns the journal', async () => {
    const folder = await makeTempDir();
    await beginMediaImport(folder, journal);
    await writeFile(join(folder, journal.file), 'registered bytes');
    await recoverMediaImports(
      folder,
      {
        ...EMPTY_MEDIA_LIST,
        items: [
          {
            id: createMediaId('00000000-0000-4000-8000-000000000998'),
            file: journal.file,
            name: 'Kept',
            kind: 'image',
            size: 16,
          },
        ],
      },
      recordingLogger(),
    );
    expect(await readFile(join(folder, journal.file), 'utf8')).toBe(
      'registered bytes',
    );
    await expect(
      readFile(join(folder, '.imports', `${ID}.json`)),
    ).rejects.toMatchObject({code: 'ENOENT'});
  });

  it('ignores malformed ownership without touching the claimed file', async () => {
    const folder = await makeTempDir();
    await mkdir(join(folder, '.imports'));
    await writeFile(join(folder, 'keep.png'), 'keep');
    await writeFile(
      join(folder, '.imports', `${ID}.json`),
      JSON.stringify({...journal, file: '../keep.png'}),
    );
    const log = recordingLogger();
    await recoverMediaImports(folder, EMPTY_MEDIA_LIST, log);
    expect(await readFile(join(folder, 'keep.png'), 'utf8')).toBe('keep');
    expect(log.messages('warn')).toEqual([
      'could not recover an interrupted media import',
    ]);
  });

  it.each(['../outside', 'a/b', 'a\\b', 'C:stream', '', '.', '..'])(
    'rejects unsafe filename %s',
    file => {
      expect(parseMediaImportJournal({...journal, file}).ok).toBe(false);
    },
  );
  it('rejects unknown versions and accepts the intended filename', () => {
    expect(parseMediaImportJournal(journal).ok).toBe(true);
    expect(parseMediaImportJournal({...journal, version: 2}).ok).toBe(false);
  });
});

/** The id of the `index`-th invented unfinished import. */
function importId(index: number) {
  return createMediaId(
    `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  );
}

async function exists(path: string): Promise<boolean> {
  try {
    await readdir(path);
    return true;
  } catch {
    return false;
  }
}

describe('media import journal ownership', () => {
  it('retires a finished import and its folder, and keeps the folder for another one', async () => {
    const folder = await makeTempDir();
    const other = {...journal, mediaId: importId(1), file: 'other.png'};
    await beginMediaImport(folder, journal);
    await beginMediaImport(folder, other);

    await finishMediaImport(folder, journal.mediaId);
    expect(await readdir(join(folder, '.imports'))).toEqual([
      `${other.mediaId}.json`,
    ]);
    await finishMediaImport(folder, other.mediaId);
    await finishMediaImport(folder, other.mediaId);

    expect(await exists(join(folder, '.imports'))).toBe(false);
  });

  it('refuses an invalid journal and the 201st unfinished import before writing', async () => {
    const folder = await makeTempDir();
    await expect(
      beginMediaImport(folder, {...journal, file: '../escape.png'}),
    ).rejects.toThrow('Invalid import journal');
    for (let index = 0; index < 200; index += 1) {
      await beginMediaImport(folder, {...journal, mediaId: importId(index)});
    }

    await expect(
      beginMediaImport(folder, {...journal, mediaId: importId(200)}),
    ).rejects.toThrow('Too many unfinished media imports');
    expect(await readdir(join(folder, '.imports'))).toHaveLength(200);
  });

  it('keeps a folder that has the copy name, and a journal too large to trust, and says so', async () => {
    const folder = await makeTempDir();
    await beginMediaImport(folder, journal);
    await mkdir(join(folder, journal.file));
    const large = {...journal, mediaId: importId(2), file: 'large.png'};
    await writeFile(join(folder, large.file), 'unregistered bytes');
    await writeFile(
      join(folder, '.imports', `${large.mediaId}.json`),
      JSON.stringify(large) + ' '.repeat(5000),
    );
    const log = recordingLogger();

    await recoverMediaImports(folder, EMPTY_MEDIA_LIST, log);

    expect(await exists(join(folder, journal.file))).toBe(true);
    expect(await readFile(join(folder, large.file), 'utf8')).toBe(
      'unregistered bytes',
    );
    expect(log.messages('warn')).toEqual([
      'could not recover an interrupted media import',
      'could not recover an interrupted media import',
    ]);
  });

  it('never follows a journal folder that is a link', async () => {
    const folder = await makeTempDir();
    const elsewhere = await makeTempDir();
    await writeFile(join(folder, journal.file), 'unregistered bytes');
    await writeFile(
      join(elsewhere, `${journal.mediaId}.json`),
      JSON.stringify(journal),
    );
    await symlink(elsewhere, join(folder, '.imports'), 'junction');
    const log = recordingLogger();

    await recoverMediaImports(folder, EMPTY_MEDIA_LIST, log);

    expect(await readFile(join(folder, journal.file), 'utf8')).toBe(
      'unregistered bytes',
    );
    expect(log.messages('warn')).toEqual([
      'could not read the media import journal',
    ]);
    await expect(beginMediaImport(folder, journal)).rejects.toThrow(
      'Import journal must not be a link',
    );
  });
});
