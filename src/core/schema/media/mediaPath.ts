import * as v from 'valibot';
import {checkPart} from '../common/fileFormat';
import {payloadObject} from '../common/payload';

export const MEDIA_DEPTH = 8;
export const MEDIA_FOLDER_LIMIT = 10_000;
const COMPONENT_LIMIT = 255;
const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/u;
const DEVICE =
  /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\s*\.|$)/i;

export function validMediaName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= COMPONENT_LIMIT &&
    !name.startsWith('.') &&
    !/[. ]$/.test(name) &&
    !FORBIDDEN.test(name) &&
    !DEVICE.test(name)
  );
}

export function pictureFileName(title: string): string {
  const clean = title
    .replace(new RegExp(FORBIDDEN, 'gu'), ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '');
  return validMediaName(clean)
    ? clean
    : clean === ''
      ? '이미지'
      : DEVICE.test(clean)
        ? `_${clean}`
        : clean;
}

export function reservedFolder(path: string): boolean {
  return path.split('/')[0]?.toLowerCase() === 'imported';
}

export function mediaParent(file: string): string {
  const path = file.replaceAll('\\', '/');
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

export function mediaStem(file: string): string {
  const leaf = file.split(/[/\\]/).at(-1) ?? '';
  const dot = leaf.lastIndexOf('.');
  return dot > 0 ? leaf.slice(0, dot) : leaf;
}

export const mediaFolderPath = v.pipe(
  v.string(),
  v.maxLength(MEDIA_DEPTH * (COMPONENT_LIMIT + 1)),
  v.check(path => {
    const parts = path.split('/');
    return parts.length <= MEDIA_DEPTH && parts.every(validMediaName);
  }),
);

export function parseMediaFolderRequest(value: unknown) {
  return checkPart(payloadObject({folder: mediaFolderPath}), value);
}
