import {realpathSync, watch} from 'node:fs';
/** How long changes in the folder gather before the list follows them. */
export const FOLDER_SYNC_DELAY_MS = 1_000;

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

// NOTE(0913vision): Windows' watcher asserts and ends the process when the
// folder is named by its short 8.3 form (C:\Users\RUNNER~1\...), so it
// watches the folder's full name.
export function watchFolder(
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
