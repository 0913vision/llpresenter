import type {MediaId} from '@core/schema/common/ids';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';

/**
 * How the files of the pictures the app makes from imported slides begin in
 * the media folder; such a picture belongs to its slides and is hidden in the
 * 미디어 list.
 */
const APP_PICTURE_PREFIX = 'llp-ppt-';
export const IMPORTED_FOLDER = 'imported';

export function importedSlideFile(id: MediaId, extension: string): string {
  return `${IMPORTED_FOLDER}/${APP_PICTURE_PREFIX}${id}${extension}`;
}

/** Whether a file of the media folder is a picture the app made from slides. */
export function isAppPicture(fileName: string): boolean {
  return fileName.toLowerCase().startsWith(APP_PICTURE_PREFIX);
}

/** Names a new PowerPoint background without colliding with the media list. */
export function powerpointBackgroundName(
  title: string,
  names: Iterable<string>,
): string {
  const used = new Set([...names].map(name => name.trim().normalize('NFC')));
  const stem = title.trim().normalize('NFC') || '가져온 곡';
  for (let number = 1; ; number++) {
    const suffix = ` 배경${number === 1 ? '' : ` ${number}`}`;
    let base = '';
    for (const letter of stem) {
      if (base.length + letter.length + suffix.length > MEDIA_LIMITS.name) {
        break;
      }
      base += letter;
    }
    const candidate = `${base.trimEnd()}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}
