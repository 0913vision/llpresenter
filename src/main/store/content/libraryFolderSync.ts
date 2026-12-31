import {isMissingFile} from '../../base/files/fsErrors';
import {stat} from 'node:fs/promises';
import {join} from 'node:path';
import {
  FOLDER_SYNC_DELAY_MS,
  REFOLLOW_MS,
  FOLDER_CHECK_MS,
  watchFolder,
} from '../../base/files/folderWatch';
import type {Logger} from '../../base/log';
import type {Song} from '@core/schema/songs/song';
import type {StoredFile} from '../files/library';
import {scanSongFolders} from '../files/songFolders';
import {loadFile} from '../files/readFiles';
import {parseLibrarySong} from '../files/librarySongFile';

type Files = ReadonlyMap<string, StoredFile<Song> | null>;
interface Options {
  readonly roots: {readonly songs: string; readonly scores: string};
  readonly log: Logger;
  readonly revision?: () => number;
  readonly apply: (
    files: Files,
    folders: readonly string[],
    state: {settling: boolean; revision: number | undefined},
  ) => Promise<boolean>;
  readonly watch?: typeof watchFolder;
  readonly now?: () => number;
}
interface Observation {
  readonly stamp: string;
  readonly since: number;
  readonly loaded?: StoredFile<Song> | null;
}

/** Follows both trees together so that a move or duplicate has one decision. */
export class LibraryFolderSync {
  private readonly stops = new Map<string, () => void>();
  private readonly observations = new Map<string, Observation>();
  private readonly invalid = new Set<string>();
  private readonly changed = new Set<string>();
  private due = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private running = Promise.resolve();
  private stopped = false;
  private readonly lost = new Set<string>();

  constructor(private readonly options: Options) {}

  start(): void {
    this.follow();
    this.schedule(0);
  }

  async dispose(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    for (const stop of this.stops.values()) stop();
    this.stops.clear();
    await this.running;
  }

  private follow(): void {
    for (const root of new Set([
      this.options.roots.songs,
      this.options.roots.scores,
    ])) {
      if (this.stops.has(root)) continue;
      const lost = (error: unknown): void => {
        if (!this.lost.has(root) && !isMissingFile(error)) {
          this.options.log.warn('Could not follow the library folder', {
            root,
            error,
          });
        }
        this.lost.add(root);
        this.stops.get(root)?.();
        this.stops.delete(root);
        this.schedule(REFOLLOW_MS);
      };
      try {
        this.stops.set(
          root,
          (this.options.watch ?? watchFolder)(
            root,
            path => {
              if (path) this.changed.add(join(root, path).toLowerCase());
              this.schedule(FOLDER_SYNC_DELAY_MS);
            },
            lost,
          ),
        );
        this.lost.delete(root);
      } catch (error: unknown) {
        lost(error);
      }
    }
  }

  private schedule(delay: number): void {
    if (this.stopped) return;
    const due = (this.options.now ?? Date.now)() + delay;
    if (this.timer !== undefined) {
      if (due >= this.due) return;
      clearTimeout(this.timer);
    }
    this.due = due;
    this.timer = setTimeout(() => {
      delete this.timer;
      this.sync().catch((error: unknown) => {
        this.options.log.warn('Could not scan the library', error);
        this.schedule(REFOLLOW_MS);
      });
    }, delay);
  }

  /** Waits for the current scan and checks the folders once more. */
  sync(): Promise<void> {
    this.running = this.running.then(
      () => this.scan(),
      () => this.scan(),
    );
    return this.running;
  }

  private isStopped(): boolean {
    return this.stopped;
  }

  private async scan(): Promise<void> {
    if (this.isStopped()) return;
    this.follow();
    const {songs, scores} = this.options.roots;
    const revision = this.options.revision?.();
    const changed = new Set(this.changed);
    this.changed.clear();
    const [library, sheets] = await Promise.all([
      scanSongFolders(songs),
      scanSongFolders(scores),
    ]);
    const problem = library.problems[0] ?? sheets.problems[0];
    if (problem) throw new Error(problem.message);
    const paths = [...library.files, ...sheets.files];
    const scorePaths = new Set(sheets.files);
    const files = new Map<string, StoredFile<Song> | null>();
    const present = new Set(paths);
    for (const path of this.observations.keys()) {
      if (!present.has(path)) {
        this.observations.delete(path);
        this.invalid.delete(path);
      }
    }
    let waiting = false;

    for (let offset = 0; offset < paths.length; offset += 8) {
      const batch = await Promise.all(
        paths.slice(offset, offset + 8).map(async file => {
          const info = await stat(file);
          const stamp = `${info.size}:${info.mtimeMs}:${info.ctimeMs}:${info.ino}`;
          const now = (this.options.now ?? Date.now)();
          const prior = this.observations.get(file);
          if (prior?.stamp === stamp && !changed.has(file.toLowerCase())) {
            if (prior.loaded !== undefined) return prior.loaded;
            if (now - prior.since >= FOLDER_SYNC_DELAY_MS) {
              const result = await loadFile(file, (text, path) =>
                parseLibrarySong(text, path, scorePaths.has(file)),
              );
              if (
                !result.ok &&
                result.error.kind === 'read' &&
                result.error.reasonKind !== 'invalid-content'
              ) {
                throw new Error(result.error.message);
              }
              if (!result.ok && !this.invalid.has(file)) {
                this.options.log.warn('Ignored library file', result.error);
                this.invalid.add(file);
              }
              if (result.ok) this.invalid.delete(file);
              const loaded =
                result.ok && result.value ? {...result.value, file} : null;

              this.observations.set(file, {...prior, loaded});
              return loaded;
            }
          } else this.observations.set(file, {stamp, since: now});
          return undefined;
        }),
      );
      for (const [index, loaded] of batch.entries()) {
        const file = paths[offset + index];
        if (file === undefined) continue;
        if (loaded === undefined) {
          waiting = true;
          files.set(file, null);
        } else files.set(file, loaded);
      }
    }
    if (this.isStopped()) return;
    if (waiting || this.changed.size) this.schedule(FOLDER_SYNC_DELAY_MS);
    else this.schedule(FOLDER_CHECK_MS);
    if (this.changed.size === 0) {
      const accepted = await this.options.apply(files, library.folders, {
        settling: waiting,
        revision,
      });
      if (!accepted) this.schedule(FOLDER_SYNC_DELAY_MS);
    }
  }
}
