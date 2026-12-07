import type {BrowserWindow, WebContents} from 'electron';

/** Returns the window's contents while both are still available. */
export function liveContents(
  window: Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null,
): WebContents | null {
  if (window === null || window.isDestroyed()) return null;
  const contents = window.webContents;
  return contents.isDestroyed() ? null : contents;
}
