import type {MediaItem} from '@core/schema/media/mediaList';
import {mediaParent} from '@core/schema/media/mediaPath';

/** Keep empty folders and branches containing any visible media. */
export function visibleMediaFolders(
  folders: readonly string[],
  items: ReadonlyArray<Pick<MediaItem, 'file' | 'internal'>>,
): string[] {
  const internal = new Set<string>();
  const visible = new Set<string>();
  for (const item of items) {
    const paths = item.internal ? internal : visible;
    let folder = mediaParent(item.file);
    while (folder && !paths.has(folder)) {
      paths.add(folder);
      folder = mediaParent(folder);
    }
  }
  return folders.filter(path => !internal.has(path) || visible.has(path));
}
