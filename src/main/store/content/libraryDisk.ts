import type {SongId} from '@core/schema/common/ids';
import {parseSong, type Song} from '@core/schema/songs/song';
import type {StoredFile} from '../files/library';
import type {SaveRequest} from '../files/saver';
import type {WriteResult} from '../files/fileWriter';
import {readTextFile} from '../files/readFiles';
import {parseLibrarySong} from '../files/librarySongFile';

type Version = Pick<StoredFile<Song>, 'data' | 'access' | 'file'>;

/** Keeps the last accepted disk version across the autosave debounce. */
export class LibraryDisk {
  private readonly versions: Map<string, Version>;
  private active = false;
  constructor(
    loaded: ReadonlyMap<string, StoredFile<Song>>,
    private readonly conflict: (id: SongId) => void,
  ) {
    this.versions = new Map(loaded);
  }
  start(): void {
    this.active = true;
  }
  record(id: string, file: Version | undefined): void {
    if (file) this.versions.set(id, file);
    else this.versions.delete(id);
  }
  matches(current: Version, next: StoredFile<Song> | undefined): boolean {
    const prior = this.versions.get(current.data.id);
    return (
      next !== undefined &&
      prior?.access === next.access &&
      JSON.stringify(prior.data) === JSON.stringify(next.data)
    );
  }
  removed(id: string): void {
    this.versions.delete(id);
  }
  saved({target, text}: SaveRequest): void {
    if (target.kind !== 'song') return;
    const parsed = parseSong(text, target.file);
    if (parsed.ok) this.record(target.id, {...parsed.value, file: target.file});
  }
  /** Checks before the write, since autosave can run before a watcher settles. */
  async check({target, text}: SaveRequest): Promise<WriteResult | undefined> {
    if (!this.active || target.kind !== 'song') return;
    const {file, id} = target;
    const prior = this.versions.get(id);
    const read = await readTextFile(file);
    if (!read.ok) {
      return {ok: false, error: {file, message: read.error.message}};
    }
    if (read.value === text) return;
    if (read.value === null) {
      if (prior) this.conflict(prior.data.id);
      return;
    }
    const next = parseLibrarySong(read.value, file, Boolean(prior?.data.score));
    if (
      !next.ok ||
      next.value.data.id !== id ||
      next.value.access !== 'editable' ||
      !prior
    ) {
      return {
        ok: false,
        error: {
          file,
          message:
            'The library file is invalid, read-only or belongs to another song',
        },
      };
    }
    if (!this.matches(prior, {...next.value, file})) {
      this.conflict(prior.data.id);
    }
    return undefined;
  }
}
