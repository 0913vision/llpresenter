/**
 * Opens the service picker of a 예배 title. Returns false when that title is
 * not on screen or cannot open its picker now.
 */
type PickerOpener = () => boolean;

const openers = new Set<PickerOpener>();
let pending = false;

/**
 * Lets a 예배 title answer requests from the 파일 menu and Ctrl O.
 *
 * @returns A function that stops listening.
 */
export function onServicePickerRequest(open: PickerOpener): () => void {
  openers.add(open);
  return () => {
    openers.delete(open);
  };
}

/**
 * Opens the picker under the 예배 title on screen, as a click on the title
 * does. When no title is on screen, `showTitle` brings a workspace that has
 * one, and the picker opens there once its title shows.
 */
export function requestServicePicker(showTitle?: () => void): void {
  for (const open of openers) {
    if (open()) {
      pending = false;
      return;
    }
  }
  if (showTitle === undefined) return;
  pending = true;
  showTitle();
}

/** Takes a request that waited for a 예배 title to show; true once. */
export function takePendingServicePicker(): boolean {
  const waiting = pending;
  pending = false;
  return waiting;
}
