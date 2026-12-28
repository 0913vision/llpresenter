import {readdir, stat} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {
  MEDIA_DEPTH,
  MEDIA_FOLDER_LIMIT,
  validMediaName,
} from '@core/schema/media/mediaPath';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {realPathInside} from '../base/files/insideRoots';
import {isMissingFile} from '../base/files/fsErrors';
import {mediaKindOf} from './mediaKinds';

export interface FolderFile {
  readonly path: string;
  readonly changed: number;
  readonly kind: NonNullable<ReturnType<typeof mediaKindOf>>;
  readonly size: number;
  readonly modified: number;
  readonly parent: string;
}

export interface MediaScan {
  readonly occupied?: string[];
  readonly folders: string[];
  readonly files: Map<string, FolderFile>;
}

export async function scanMedia(
  root: string,
  writing: ReadonlySet<string>,
): Promise<MediaScan> {
  const occupied: string[] = [];
  const scan: MediaScan = {folders: [], files: new Map(), occupied};
  async function read(
    folder: string,
    relative: string,
    depth: number,
  ): Promise<void> {
    const entries = await readdir(folder, {withFileTypes: true});
    if (relative && entries.length) occupied.push(relative);
    const parent = await stat(folder, {bigint: true});
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const path = join(folder, entry.name);
      const local = relative ? `${relative}/${entry.name}` : entry.name;
      if (
        entry.isDirectory() &&
        depth < MEDIA_DEPTH &&
        validMediaName(entry.name)
      ) {
        if (scan.folders.length >= MEDIA_FOLDER_LIMIT) {
          throw new Error('Too many media folders');
        }
        if ((await realPathInside(path, [root])) === null) continue;
        scan.folders.push(local);
        await read(path, local, depth + 1);
        continue;
      }
      const kind = mediaKindOf(entry.name);
      if (
        !entry.isFile() ||
        kind === null ||
        writing.has(local.toLowerCase())
      ) {
        continue;
      }
      if (scan.files.size >= MEDIA_LIMITS.items) {
        throw new Error('Too many media files');
      }
      const info = await stat(path).catch((error: unknown) => {
        if (isMissingFile(error)) return null;
        throw error;
      });
      if (
        info === null ||
        !info.isFile() ||
        (await realPathInside(path, [root])) === null
      ) {
        continue;
      }
      scan.files.set(path.toLowerCase(), {
        path,
        changed: Math.max(info.birthtimeMs, info.ctimeMs, info.mtimeMs),
        kind,
        size: info.size,
        modified: info.mtimeMs,
        parent:
          parent.ino === 0n
            ? dirname(path).toLowerCase()
            : `${parent.dev}:${parent.ino}`,
      });
    }
  }
  await read(root, '', 0);
  scan.folders.sort();
  occupied.sort();
  return scan;
}
