import {lstat, open} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {parseService, type Service} from '@core/schema/services/service';
import {BUNDLE_LIMITS} from '@core/schema/services/bundle';
import {
  VERSION_LIMIT,
  type VersionSummary,
} from '@core/schema/services/serviceVersions';
import {FOLDER_NAMES, type DataLocations} from '../locations/locations';
import {backupFolders, backupTime} from '../files/backup';
import {copyName} from '../files/recoveryCopies';
import {listFolder} from '../files/readFiles';
import type {StoredDocument} from '../files/documents';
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

export class ServiceVersions {
  constructor(
    private readonly locations: DataLocations,
    private readonly log: Logger,
  ) {}
  private async candidates(
    current: StoredDocument<Service>,
  ): Promise<Candidate[]> {
    const folder = join(this.locations.recovery, 'service', current.data.id);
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
            file: join(
              this.locations.backups,
              key,
              FOLDER_NAMES.services,
              basename(current.file),
            ),
          });
        }
      }
    }
    return files.sort((a, b) => b.time - a.time).slice(0, VERSION_LIMIT);
  }
  private async load(
    candidate: Candidate,
    id: string,
  ): Promise<Service | null> {
    const {file} = candidate;
    try {
      if (!(await lstat(file)).isFile()) {
        throw new Error('Expected a regular file');
      }
      const handle = await open(file, 'r');
      try {
        const {size} = await handle.stat();
        if (size > BUNDLE_LIMITS.file) {
          throw new Error('Service file too large');
        }
        const bytes = Buffer.alloc(size);
        if ((await handle.read(bytes)).bytesRead !== size) {
          throw new Error('Incomplete service file');
        }
        const parsed = parseService(
          new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(
            bytes,
          ),
          file,
        );
        if (!parsed.ok) throw new Error(parsed.error.message);
        if (parsed.value.data.id !== id) {
          throw new Error('Unexpected service ID');
        }
        return parsed.value.data;
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (!candidate.backup || !isMissingFile(error)) {
        this.log.warn('Skipped unreadable service version', {file, error});
      }
      return null;
    }
  }
  async list(current: StoredDocument<Service>): Promise<VersionSummary[]> {
    const versions: VersionSummary[] = [];
    let newer = current.data;
    for (const candidate of await this.candidates(current)) {
      const service = await this.load(candidate, current.data.id);
      if (service === null || isDeepStrictEqual(service, newer)) continue;
      newer = service;
      const {key, time, backup} = candidate;
      versions.push({
        key,
        time,
        backup,
        count: service.order.filter(item => item.kind !== 'header').length,
      });
    }
    return versions;
  }
  async read(current: StoredDocument<Service>, key: string) {
    const candidate = (await this.candidates(current)).find(
      file => file.key === key,
    );
    if (candidate === undefined) return null;
    const service = await this.load(candidate, current.data.id);
    return service === null ? null : {service, time: candidate.time};
  }
}
