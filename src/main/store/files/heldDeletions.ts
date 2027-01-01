import {mainStall} from '../../base/mainStall';
import {randomUUID} from 'node:crypto';
import {
  link,
  mkdir,
  readdir,
  rename,
  rmdir,
  stat,
  unlink,
} from 'node:fs/promises';
import {basename, dirname, join} from 'node:path';
import {fileExists} from '../../base/files/fileExists';
import {isMissingFile} from '../../base/files/fsErrors';
import type {Logger} from '../../base/log';

export const HELD_FOLDER_NAME = '.deleted';
const LINK_PREFIX = 'link-';

/** Selects the deletion function once when the store opens. */
export function trashFor(
  env: NodeJS.ProcessEnv,
  trash: HeldDeletionsOptions['trash'],
): HeldDeletionsOptions['trash'] {
  return env.LLP_TEST_TRASH === 'remove' ? unlink : trash;
}

export interface HeldDeletionsOptions {
  /** Sends a file to the Windows recycle bin. */
  readonly trash: (file: string) => Promise<void>;
  readonly log: Logger;
}

/** What a store needs to hold the file of a deletion and to bring it back. */
export type DeletionHold = Pick<HeldDeletions, 'hold' | 'holds' | 'restore'> &
  Partial<Pick<HeldDeletions, 'inPlace' | 'trashFolder'>>;

/** Keeps undo links for trashed files and defers files still in use. */
export class HeldDeletions {
  /** Each held file by the path it was deleted from; the same path when it couldn't move. */
  private readonly held = new Map<string, string>();

  constructor(private readonly options: HeldDeletionsOptions) {}

  /** Returns no-undo only when trashing succeeded without a recovery link. */
  async hold(
    file: string,
    inPlace = false,
    holdingParent = dirname(file),
  ): Promise<'no-undo' | undefined> {
    const finish = mainStall.busy('library');
    try {
      if (this.held.has(file)) {
        if (this.inPlace(file) || !(await fileExists(file))) return undefined;
        await this.restore(file);
      }
      if (inPlace) {
        this.held.set(file, file);
        return undefined;
      }
      if (!(await fileExists(file))) return undefined;
      const at = join(
        holdingParent,
        HELD_FOLDER_NAME,
        LINK_PREFIX + randomUUID(),
        basename(file),
      );
      const linked = await this.keepLink(file, at);
      try {
        await this.options.trash(file);
      } catch (error: unknown) {
        this.options.log.warn(
          'could not send a deleted file to the recycle bin',
          {file, error},
        );
        this.held.set(file, file);
        if (linked) await this.unlink(at);
        return undefined;
      }
      if (!linked) return 'no-undo';
      this.held.set(file, at);
      return undefined;
    } finally {
      finish();
    }
  }

  private async keepLink(file: string, at: string): Promise<boolean> {
    try {
      await mkdir(dirname(at), {recursive: true});
      await link(file, at);
      return true;
    } catch (error: unknown) {
      this.options.log.warn('could not keep a deletion undo link', {
        file,
        error,
      });
      await removeEmpty(dirname(at));
      return false;
    }
  }

  private async unlink(at: string): Promise<void> {
    try {
      await unlink(at);
      await removeEmpty(dirname(at));
    } catch (error: unknown) {
      if (!isMissingFile(error)) {
        this.options.log.warn('could not remove a deletion undo link', {
          at,
          error,
        });
      }
    }
  }

  async trashFolder(path: string): Promise<void> {
    const finish = mainStall.busy('library');
    try {
      if (process.env.LLP_TEST_TRASH === 'remove') await rmdir(path);
      else await this.options.trash(path);
    } finally {
      finish();
    }
  }

  /** Whether a deleted file is held for this path. */
  holds(file: string): boolean {
    return this.held.has(file);
  }

  /** Whether a file still waits at its original path. */
  inPlace(file: string): boolean {
    return this.held.get(file) === file;
  }

  /** Puts a held file back where it was deleted from; nothing when none is held there. */
  async restore(file: string): Promise<void> {
    const finish = mainStall.busy('library');
    try {
      const at = this.held.get(file);
      if (at === undefined) return;
      if (at !== file) {
        if (!(await fileExists(file))) await link(at, file);
        await this.unlink(at);
      }
      this.held.delete(file);
    } finally {
      finish();
    }
  }

  /** Drops undo links and trashes deferred files at close. */
  async discard(): Promise<void> {
    const finish = mainStall.busy('library');
    try {
      const held = [...this.held];
      this.held.clear();
      for (const [file, at] of held) {
        if (file === at) await this.send(file, at);
        else await this.unlink(at);
      }
    } finally {
      finish();
    }
  }

  /** Removes links left by a crashed run and handles older moved files. */
  async sweep(folders: readonly string[]): Promise<void> {
    const active = new Set(this.held.values());
    for (const folder of folders) {
      const holding = join(folder, HELD_FOLDER_NAME);
      for (const entry of await this.entries(holding)) {
        await this.sweepEntry(folder, entry, active);
      }
    }
  }

  private async sweepEntry(
    folder: string,
    entry: string,
    active: ReadonlySet<string>,
  ): Promise<void> {
    const directory = join(folder, HELD_FOLDER_NAME, entry);
    for (const name of await this.entries(directory)) {
      const at = join(directory, name);
      if (active.has(at)) continue;
      if (entry.startsWith(LINK_PREFIX)) await this.unlink(at);
      else await this.send(join(folder, name), at);
    }
  }

  /** Older versions moved the original into a UUID folder. */
  private async send(file: string, at: string): Promise<void> {
    if (at === file && !(await fileExists(file))) return;
    const parent = await stat(dirname(file)).catch((error: unknown) => {
      if (!isMissingFile(error)) {
        this.options.log.warn('could not inspect a deleted file location', {
          file,
          error,
        });
      }
      return undefined;
    });
    const from =
      at !== file && parent?.isDirectory() === true && !(await fileExists(file))
        ? file
        : at;
    try {
      if (from !== at) await rename(at, from);
      await this.options.trash(from);
    } catch (error: unknown) {
      if (from !== at) await rename(from, at).catch(() => undefined);
      this.options.log.warn(
        'could not send a deleted file to the recycle bin',
        {
          file,
          error,
        },
      );
      return;
    }
    await removeEmpty(dirname(at));
  }

  /** The names in a holding folder; none when there is none. */
  private async entries(folder: string): Promise<readonly string[]> {
    try {
      return await readdir(folder);
    } catch (error: unknown) {
      if (!isMissingFile(error)) {
        this.options.log.warn('could not list deleted files', {folder, error});
      }
      return [];
    }
  }
}

/** Removes a holding folder and `.deleted` above it once they are empty. */
async function removeEmpty(folder: string): Promise<void> {
  if (basename(dirname(folder)) !== HELD_FOLDER_NAME) return;
  for (const empty of [folder, dirname(folder)]) {
    try {
      await rmdir(empty);
    } catch {
      return;
    }
  }
}
