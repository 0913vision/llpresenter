import {randomUUID} from 'node:crypto';
import {dirname, join} from 'node:path';
import {mkdir, writeFile, rm, rmdir} from 'node:fs/promises';
import {
  existsSync,
  linkSync,
  renameSync,
  unlinkSync,
  copyFileSync,
  constants,
} from 'node:fs';

function createdFolders(folder: string, created: string) {
  const paths: string[] = [];
  let current = folder;
  while (current !== created && current !== dirname(current)) {
    paths.push(current);
    current = dirname(current);
  }
  if (current === created) paths.push(created);
  return paths;
}

export interface Write {
  readonly file: string;
  readonly data: string | Buffer;
  readonly replace?: boolean;
}

/** Stage beside each target, including when library folders are on different
 * volumes. The short commit runs in one turn with the revision check. */
export async function commitFiles(
  writes: readonly Write[],
  validate: () => void,
  publish: () => void,
) {
  const staged: Array<{write: Write; temp: string}> = [];
  const folders: string[] = [];
  const undo: Array<() => void> = [];
  const backups: string[] = [];
  let committed = false;
  try {
    for (const write of writes) {
      const folder = dirname(write.file);
      const created = await mkdir(folder, {recursive: true});
      if (created) folders.push(...createdFolders(folder, created));
      const temp = join(folder, `.${randomUUID()}.tmp`);
      staged.push({write, temp});
      await writeFile(temp, write.data, {flag: 'wx', flush: true});
    }
    validate();
    for (const {
      write: {file, replace},
      temp,
    } of staged) {
      if (replace && existsSync(file)) {
        const backup = `${temp}.old`;
        copyFileSync(file, backup, constants.COPYFILE_EXCL);
        backups.push(backup);
        renameSync(temp, file);
        undo.push(() => renameSync(backup, file));
      } else {
        linkSync(temp, file);
        undo.push(() => unlinkSync(file));
      }
    }
    committed = true;
    publish();
  } catch (error) {
    const failures: unknown[] = [];
    if (committed) throw error;
    for (const rollback of undo.reverse()) {
      try {
        rollback();
      } catch (failure: unknown) {
        failures.push(failure);
      }
    }
    if (failures.length) {
      throw new AggregateError(failures, 'Bundle rollback failed', {
        cause: error,
      });
    }
    throw error;
  } finally {
    for (const {temp} of staged) {
      await rm(temp, {force: true}).catch(() => undefined);
    }
    for (const backup of backups) {
      await rm(backup, {force: true}).catch(() => undefined);
    }
    if (!committed) {
      for (const folder of folders) await rmdir(folder).catch(() => undefined);
    }
  }
}
