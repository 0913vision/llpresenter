import {mainStall} from '../base/mainStall';
import {realpathSync, watch} from 'node:fs';
import {readdir, readFile, stat} from 'node:fs/promises';
import {scanMedia, type MediaScan, type FolderFile} from './mediaScan';
import {parseMediaImportJournal} from '@core/schema/media/mediaImportJournal';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {join, resolve} from 'node:path';
import {mediaMatches} from './mediaMatches';
import type {MediaId} from '@core/schema/common/ids';
import type {
  MediaDocument,
  MediaEditResult,
} from '@core/schema/media/mediaEdit';
import type {Logger} from '../base/log';
import {isInside} from '../store/locations/locations';

/** How long changes in the folder gather before the list follows them. */
export const FOLDER_SYNC_DELAY_MS = 1_000;

/**
 * How long to wait for a recent file found without a watch notification.
 */
export const SETTLE_MS = 5_000;

/** How long a file handed to `adopt` is left alone before it is tried again. */
const ADOPT_TIMEOUT_MS = 120_000;

/**
 * How often the folder is looked for again after it went away or could not be
 * read, as when it is deleted and restored from the 휴지통.
 */
export const REFOLLOW_MS = 10_000;

/**
 * How often the folder is checked to still be the one heard. Windows tells a
 * watch nothing when its folder is moved or sent to the 휴지통, so a new folder
 * made at the same place would go unheard.
 */
export const FOLDER_CHECK_MS = 30_000;

/** The folder where imports keep a note of the file each one is writing. */
const IMPORT_NOTES = '.imports';

/** What the folder sync uses of the media store. */
export interface FolderSyncStore {
  get(): MediaDocument;
  /** The fixed media folder. */
  readonly folder: string;
  fileOf(mediaId: string): string | null;
  retire(mediaIds: readonly MediaId[]): Promise<MediaEditResult>;
  revive(
    mediaIds: readonly MediaId[],
    paths?: ReadonlyMap<MediaId, string>,
  ): Promise<MediaEditResult> | null;
  holdsDeleted(file: string): boolean;
  waitForFiles?(): Promise<void>;
  reconcileFolder?(
    scan: Pick<MediaScan, 'folders' | 'occupied'>,
    paths: ReadonlyMap<string, string>,
    revision: number,
  ): Promise<MediaEditResult>;
}

/** The arguments of the {@link MediaFolderSync} constructor. */
export interface MediaFolderSyncOptions {
  readonly store: FolderSyncStore;
  /** Puts files that are already in the folder into the list, as importing them does. */
  readonly adopt: (files: readonly string[]) => Promise<void>;
  readonly log: Logger;
  readonly now?: () => number;
  /**
   * Hears changes in the folder, and when it is lost, as when the folder is
   * deleted; `fs.watch` by default.
   */
  readonly watch?: (
    folder: string,
    onChange: (relativePath?: string) => void,
    onLost: (error: unknown) => void,
  ) => () => void;
  readonly delayMs?: number;
  /** How often a lost folder is looked for; {@link REFOLLOW_MS} by default. */
  readonly refollowMs?: number;
  /** How often the folder is checked; {@link FOLDER_CHECK_MS} by default. */
  readonly checkMs?: number;
  /**
   * Which folder is at the path now, or null when none is; the disk and file
   * number by default.
   */
  readonly identify?: (folder: string) => Promise<string | null>;
}

/**
 * Keeps the 미디어 list to the files of the fixed media folder:
 * a file in the folder is in the list, coming back as it was when the list
 * keeps a record of it; an item whose file left the folder leaves the list as
 * a record. It follows the folder at launch and whenever it changes. A folder
 * that can't be read, went away or was replaced by another changes nothing,
 * and is looked for again every {@link REFOLLOW_MS} until it is back.
 */
export class MediaFolderSync {
  private previous: MediaScan | undefined;
  /** Returning files still waiting for their writes to finish. */
  private readonly settling = new Set<string>();
  private running: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private refollowTimer: ReturnType<typeof setTimeout> | undefined;
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  /** Which folder the watch hears, once known. */
  private heard: string | null = null;
  private stopWatch: (() => void) | undefined;
  private disposed = false;
  /** Whether the folder is lost, so the loss is logged once, not every look. */
  private lost = false;
  /** Files handed to `adopt`, by when, until they are in the list. */
  private readonly adopting = new Map<string, number>();
  /** Watch paths and the time of their last observation, until they settle. */
  private readonly changed = new Map<string, number>();

  constructor(private readonly options: MediaFolderSyncOptions) {}

  /** Follows the folder now and from then on. */
  start(): void {
    this.follow();
    this.schedule(0);
  }

  /** Stops following the folder; a sync under way ends on its own. */
  dispose(): Promise<void> {
    this.disposed = true;
    clearTimeout(this.timer);
    clearTimeout(this.refollowTimer);
    clearTimeout(this.checkTimer);
    this.stopWatch?.();
    return this.running;
  }

  /**
   * Hears the folder again, as a new folder made in its place, and brings the
   * list to it now: the 새로 고침 of the 미디어 list.
   */
  refresh(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    this.stopWatch?.();
    this.stopWatch = undefined;
    clearTimeout(this.checkTimer);
    clearTimeout(this.refollowTimer);
    this.follow();
    return this.sync();
  }

  /** Brings the list to the folder once, after any sync under way. */
  sync(): Promise<void> {
    this.running = this.running.then(
      () => this.once(),
      () => this.once(),
    );
    return this.running;
  }

  private schedule(delay: number): void {
    if (this.disposed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.sync().catch((error: unknown) => {
        this.options.log.warn('could not follow the media folder', error);
      });
    }, delay);
  }

  /** Hears the folder's changes, or looks for it again later. */
  private follow(): void {
    if (this.disposed) return;
    try {
      this.stopWatch = (this.options.watch ?? watchFolder)(
        this.options.store.folder,
        path => {
          if (path && this.changed.size < MEDIA_LIMITS.items) {
            this.changed.set(
              key(join(this.options.store.folder, path)),
              (this.options.now ?? Date.now)(),
            );
          }
          this.schedule(this.options.delayMs ?? FOLDER_SYNC_DELAY_MS);
        },
        error => this.lose('lost the media folder', error),
      );
    } catch (error: unknown) {
      this.lose('could not follow the media folder', error);
      return;
    }
    if (this.lost) this.schedule(0);
    this.heard = null;
    this.check();
  }

  /**
   * Remembers which folder the watch hears, then checks now and then that the
   * folder at the path is still that one.
   */
  private check(): void {
    const {store, identify = folderIdentity} = this.options;
    identify(store.folder).then(
      now => {
        if (this.disposed || this.stopWatch === undefined) return;
        if (now === null || (this.heard !== null && now !== this.heard)) {
          this.lose('the media folder went away or was replaced', {now});
          return;
        }
        this.heard = now;
        this.checkTimer = setTimeout(
          () => this.check(),
          this.options.checkMs ?? FOLDER_CHECK_MS,
        );
      },
      (error: unknown) => this.lose('could not check the media folder', error),
    );
  }

  /** Stops hearing a folder that went away and looks for it again later. */
  private lose(message: string, error: unknown): void {
    if (!this.lost) {
      this.lost = true;
      this.options.log.warn(message, {
        folder: this.options.store.folder,
        error,
      });
    }
    this.stopWatch?.();
    this.stopWatch = undefined;
    clearTimeout(this.checkTimer);
    this.changed.clear();
    if (this.disposed) return;
    clearTimeout(this.refollowTimer);
    this.refollowTimer = setTimeout(
      () => this.follow(),
      this.options.refollowMs ?? REFOLLOW_MS,
    );
  }

  /**
   * One look at the folder: items whose files left go out, records whose files
   * came back return in their order, new files are handed to adopt once they
   * have settled, and a look follows for the ones still settling.
   */
  private async once(): Promise<void> {
    const finish = mainStall.busy('media scan');
    try {
      await this.scanFolder();
    } finally {
      finish();
    }
  }

  private async scanFolder(): Promise<void> {
    if (this.disposed) return;
    await this.options.store.waitForFiles?.();
    const revision = this.options.store.get().revision;
    const {store} = this.options;
    const writing = await importsWriting(store.folder);
    const scan = await scanMedia(store.folder, writing).catch(
      (error: unknown) => ({error}),
    );
    if ('error' in scan) {
      this.lose('could not read the media folder', scan.error);
      return;
    }
    if (revision !== this.options.store.get().revision) {
      this.schedule(0);
      return;
    }
    this.foundAgain();
    const now = (this.options.now ?? Date.now)();
    this.forgetListedAdoptions(now);
    const files = [...scan.files.values()];
    const {items, removed = []} = store.get().value;
    const listed = items.flatMap(item => {
      const path = store.fileOf(item.id);
      return path && isInside(path, store.folder) ? [{path, item}] : [];
    });
    const records = removed.flatMap(record => {
      const path = resolve(store.folder, record.item.file);
      return isInside(path, store.folder) ? [{path, ...record}] : [];
    });
    const blocked = new Set(
      [...writing].map(file => key(join(store.folder, file))),
    );
    for (const {path} of [...listed, ...records, ...files]) {
      if (store.holdsDeleted(path)) blocked.add(key(path));
    }
    for (const path of this.adopting.keys()) blocked.add(path);
    const {paths, returns} = mediaMatches(this.previous, scan, {
      listed,
      removed: records,
      blocked,
      settling: this.settling,
    });
    const result = await store.reconcileFolder?.(scan, paths, revision);
    if (result && !result.ok && result.error.reason !== 'write-failed') {
      if (result.error.reason === 'stale') this.schedule(0);
      return;
    }
    await store.waitForFiles?.();
    if (
      store.get().revision !==
      (result?.ok && result.value?.revision != null
        ? result.value.revision
        : revision)
    ) {
      this.schedule(0);
      return;
    }
    await this.retireGone(files, blocked);
    const {revive, adopt, waiting} = this.newcomers(files, now, {
      returns,
      blocked,
    });
    this.previous = scan;
    if (revive.size) {
      const restored = store.revive([...revive.keys()], revive);
      if (restored) await logged(restored, this.options.log);
      this.schedule(0);
    }
    for (const file of adopt) this.adopting.set(key(file), now);
    if (adopt.length > 0) await this.options.adopt(adopt);
    if (waiting) {
      this.schedule(this.changed.size > 0 ? FOLDER_SYNC_DELAY_MS : SETTLE_MS);
    }
  }

  /** Notes that the folder can be read again after it was lost. */
  private foundAgain(): void {
    if (!this.lost) return;
    this.lost = false;
    this.options.log.info('following the media folder again', {
      folder: this.options.store.folder,
    });
  }

  /**
   * Forgets the files handed to adopt that are in the list now, or that waited
   * too long. Once listed, such a file leaves and comes back as any listed file
   * does, so this runs before items whose files left are taken out.
   */
  private forgetListedAdoptions(now: number): void {
    const listed = this.listedFiles();
    for (const [file, since] of this.adopting) {
      if (listed.has(file) || now - since > ADOPT_TIMEOUT_MS) {
        this.adopting.delete(file);
      }
    }
  }

  /** Takes out the items whose files are no longer in the folder. */
  private async retireGone(
    files: readonly FolderFile[],
    blocked: ReadonlySet<string>,
  ): Promise<void> {
    const {store, log} = this.options;
    const present = new Set(files.map(file => key(file.path)));
    const gone = store
      .get()
      .value.items.filter(item => {
        const file = store.fileOf(item.id);
        return (
          file !== null &&
          isInside(file, store.folder) &&
          !present.has(key(file)) &&
          !blocked.has(key(file))
        );
      })
      .map(item => item.id);
    if (gone.length > 0) await logged(store.retire(gone), log);
  }

  /**
   * The files of the folder the list does not have yet: the ones with a record
   * come back, the others are adopted, and the ones changed in the last
   * moments wait for the next look.
   */
  private newcomers(
    files: readonly FolderFile[],
    now: number,
    {
      returns,
      blocked,
    }: {
      returns: ReadonlyMap<MediaId, string>;
      blocked: ReadonlySet<string>;
    },
  ) {
    const listed = this.listedFiles();
    const reserved = new Set(returns.values());
    this.settling.clear();
    const ready = new Map<string, string>();
    const adopt: string[] = [];
    let waiting = false;
    const observed = new Map(this.changed);
    this.changed.clear();
    for (const file of files) {
      if (listed.has(key(file.path)) || blocked.has(key(file.path))) {
        continue;
      }
      const path = key(file.path);
      const earlier = this.previous?.files.get(path);
      const since = observed.get(path);
      const stable =
        since !== undefined &&
        now - since >= FOLDER_SYNC_DELAY_MS &&
        earlier?.kind === file.kind &&
        earlier.size === file.size &&
        earlier.modified === file.modified &&
        earlier.changed === file.changed;
      if (!stable && now - file.changed < SETTLE_MS) {
        if (since !== undefined) this.changed.set(path, now);
        if (reserved.has(path)) this.settling.add(path);
        waiting = true;
        continue;
      }
      if (reserved.has(path)) ready.set(path, file.path);
      else adopt.push(file.path);
    }
    const revive = new Map<MediaId, string>();
    for (const [id, path] of returns) {
      const file = ready.get(path);
      if (file) revive.set(id, file);
    }
    return {revive, adopt, waiting};
  }

  /** The files of the items in the list, as Windows compares them. */
  private listedFiles(): ReadonlySet<string> {
    const {store} = this.options;
    return new Set(
      store
        .get()
        .value.items.map(item => store.fileOf(item.id))
        .flatMap(file => (file === null ? [] : [key(file)])),
    );
  }
}

/** The names of the files the imports under way are writing. */
async function importsWriting(folder: string): Promise<ReadonlySet<string>> {
  let names: string[];
  try {
    names = await readdir(join(folder, IMPORT_NOTES));
  } catch {
    return new Set();
  }
  const files = await Promise.all(
    names.map(async name => {
      try {
        const note = parseMediaImportJournal(
          JSON.parse(await readFile(join(folder, IMPORT_NOTES, name), 'utf8')),
        );
        return note.ok
          ? [
              key(
                [note.value.folder, note.value.file].filter(Boolean).join('/'),
              ),
            ]
          : [];
      } catch {
        return [];
      }
    }),
  );
  return new Set(files.flat());
}

/** A path as Windows compares it: case does not count. */
function key(path: string): string {
  return path.toLowerCase();
}

async function logged(
  result: Promise<MediaEditResult>,
  log: Logger,
): Promise<void> {
  const done = await result;
  if (!done.ok && done.error.reason !== 'write-failed') {
    log.warn('could not bring the media list to the media folder', done.error);
  }
}

/** The disk and file number of a folder, or null when there is none. */
async function folderIdentity(folder: string): Promise<string | null> {
  try {
    const found = await stat(folder, {bigint: true});
    return found.isDirectory() ? `${found.dev}:${found.ino}` : null;
  } catch {
    return null;
  }
}

// NOTE(0913vision): Windows' watcher asserts and ends the process when the
// folder is named by its short 8.3 form (C:\Users\RUNNER~1\...), so it
// watches the folder's full name.
function watchFolder(
  folder: string,
  onChange: (relativePath?: string) => void,
  onLost: (error: unknown) => void,
): () => void {
  const watcher = watch(
    realpathSync.native(folder),
    {persistent: false, recursive: true},
    (_event, path) => onChange(path ?? undefined),
  );
  watcher.on('error', (error: unknown) => {
    watcher.close();
    onLost(error);
  });
  return () => watcher.close();
}
