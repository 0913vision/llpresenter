import type {SkippedBackup} from '@core/schema/app/appProblem';
import {lstat, open} from 'node:fs/promises';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {VERSION_LIMIT} from '@core/schema/common/versions';
import type {LoadedFile, FileError} from '@core/schema/common/fileFormat';
import type {Result} from '@core/common/result';
import {BUNDLE_LIMITS} from '@core/schema/services/bundle';
import {type DataLocations} from '../locations/locations';
import {backupFolders, backupTime} from '../files/backup';
import {copyName} from '../files/recoveryCopies';
import {listFolder} from '../files/readFiles';
import type {Logger} from '../../base/log';
import {isMissingFile} from '../../base/files/fsErrors';

interface Candidate {
  readonly key: string;
  readonly time: number;
  readonly backup: boolean;
  readonly file: string;
}

function recoveryTime(key: string): number | null {
  const time = Date.parse(
    key.slice(0, -5).replace(/T(\d\d)-(\d\d)-(\d\d)/, 'T$1:$2:$3'),
  );
  return Number.isFinite(time) && copyName(time) === key ? time : null;
}

interface VersionSource<T> {
  readonly kind: 'service' | 'song' | 'theme';
  readonly parse: (
    text: string,
    file: string,
  ) => Result<LoadedFile<T>, FileError>;
  readonly count: (data: T) => number;
  readonly backupFiles: (
    root: string,
  ) => Promise<readonly string[]> | readonly string[];
  readonly accepts?: (file: LoadedFile<T>) => boolean;
}

async function readText(file: string): Promise<string> {
  if (!(await lstat(file)).isFile()) throw new Error('Expected a regular file');
  const handle = await open(file, 'r');
  try {
    const {size} = await handle.stat();
    if (size > BUNDLE_LIMITS.file) throw new Error('Document too large');
    const bytes = Buffer.alloc(size);
    if ((await handle.read(bytes)).bytesRead !== size) {
      throw new Error('Incomplete document');
    }
    return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(
      bytes,
    );
  } finally {
    await handle.close();
  }
}

export class DocumentVersions<T extends {readonly id: string}> {
  constructor(
    private readonly locations: DataLocations,
    private readonly log: Logger,
    private readonly source: VersionSource<T>,
  ) {}
  private async candidates(id: string): Promise<Candidate[]> {
    const folder = join(this.locations.recovery, this.source.kind, id);
    const copies = await listFolder(folder);
    const backups = await backupFolders(this.locations.backups);
    const files: Candidate[] = [];
    if (!copies.ok) {
      this.log.warn('Could not list recovery copies', copies.error);
    } else {
      for (const key of copies.value) {
        const time = recoveryTime(key);
        if (time !== null) {
          files.push({key, time, backup: false, file: join(folder, key)});
        }
      }
    }
    if (!backups.ok) this.log.warn('Could not list backups', backups.error);
    else {
      for (const key of backups.value.complete) {
        const time = backupTime(key);
        if (time !== null) {
          files.push({
            key,
            time: time.getTime(),
            backup: true,
            file: join(this.locations.backups, key),
          });
        }
      }
    }
    return files.sort((a, b) => b.time - a.time).slice(0, VERSION_LIMIT);
  }
  private async load(candidate: Candidate, id: string): Promise<T | null> {
    const files = candidate.backup
      ? await this.source.backupFiles(candidate.file)
      : [candidate.file];
    for (const file of files) {
      try {
        const parsed = this.source.parse(await readText(file), file);
        if (!parsed.ok) throw new Error(parsed.error.message);
        if (parsed.value.data.id !== id) {
          throw new Error('Unexpected document ID');
        }
        if (this.source.accepts?.(parsed.value) === false) {
          throw new Error('Incompatible document version');
        }
        return parsed.value.data;
      } catch (error) {
        if (!candidate.backup || !isMissingFile(error)) {
          this.log.warn('Skipped unreadable document version', {file, error});
        }
      }
    }
    return null;
  }
  async skipped(backup: SkippedBackup, name: (data: T) => string) {
    const data = await this.newest(backup.id);
    if (!data) return;
    const title = name(data);
    return title ? {backup, name: title} : undefined;
  }
  async newest(id: string): Promise<T | null> {
    for (const candidate of await this.candidates(id)) {
      const data = await this.load(candidate, id);
      if (data !== null) return data;
    }
    return null;
  }
  async list(id: string, current?: T) {
    const versions = [];
    let newer = current;
    for (const candidate of await this.candidates(id)) {
      const data = await this.load(candidate, id);
      if (data === null || isDeepStrictEqual(data, newer)) continue;
      newer = data;
      const {key, time, backup} = candidate;
      versions.push({
        key,
        time,
        backup,
        count: this.source.count(data),
      });
    }
    return versions;
  }
  async read(id: string, key: string) {
    const candidate = (await this.candidates(id)).find(
      file => file.key === key,
    );
    if (candidate === undefined) return null;
    const data = await this.load(candidate, id);
    return data === null ? null : {data, time: candidate.time};
  }
}
