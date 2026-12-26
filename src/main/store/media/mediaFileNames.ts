import {readdir, rename, lstat} from 'node:fs/promises';
import {
  dirname,
  basename,
  extname,
  join,
  resolve,
  relative,
  sep,
} from 'node:path';
import {validMediaName, mediaStem} from '@core/schema/media/mediaPath';
import type {MediaItem} from '@core/schema/media/mediaList';
import {realPathInside} from '../../base/files/insideRoots';
import {isInside} from '../locations/locations';

export function managedFile(root: string, item: MediaItem): string | null {
  const file = resolve(root, item.file);
  return !item.internal && isInside(file, root) ? file : null;
}

export function namedFile(
  root: string,
  item: MediaItem,
  path: string,
): MediaItem {
  const file = relative(root, path).split(sep).join('/');
  const name = item.internal ? item.name : mediaStem(file);
  return item.file === file && item.name === name
    ? item
    : {...item, file, name};
}

export async function renameFile(
  root: string,
  {
    from,
    to,
    directory = false,
  }: {from: string; to: string; directory?: boolean},
): Promise<void> {
  if (basename(to).length > 255) {
    throw new Error('Invalid media filename');
  }
  if (
    !(directory
      ? (await lstat(from)).isDirectory()
      : (await lstat(from)).isFile()) ||
    (await realPathInside(from, [root])) === null
  ) {
    throw new Error('Unsafe media file');
  }
  const parent = dirname(to);
  if (parent !== root && (await realPathInside(parent, [root])) === null) {
    throw new Error('Unsafe destination');
  }
  const names = await readdir(parent);
  if (
    names.some(
      name =>
        (parent !== dirname(from) || name !== basename(from)) &&
        name.toLowerCase() === basename(to).toLowerCase(),
    )
  ) {
    throw new Error('Media file already exists');
  }
  await rename(from, to);
}

export function renamedPath(from: string, name: string): string {
  if (!validMediaName(name)) throw new Error('Invalid media name');
  return join(dirname(from), name + extname(from));
}
