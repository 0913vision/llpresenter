import * as v from 'valibot';
import {labelSchema} from './labels';
import {nonBlankText} from '../common/primitives';
import {uniqueNames} from '../common/uniqueNames';
import {validMediaName} from '../media/mediaPath';
import {mediaIdSchema, serviceIdSchema, songIdSchema} from '../common/ids';
import {parsePayload} from '../common/payload';

/** Bound the directory scan, the in-memory archive and each inflation independently.
 * A video may need much more room than a JSON document. */
export const BUNDLE_LIMITS = {
  entries: 4096,
  bytes: 512 * 1024 ** 2,
  inflatedBytes: 512 * 1024 ** 2,
  file: 256 * 1024 ** 2,
  json: 16 * 1024 ** 2,
  path: 240,
};

const ids = v.pipe(
  v.array(songIdSchema),
  v.maxLength(BUNDLE_LIMITS.entries),
  v.check(list => new Set(list).size === list.length),
);
const count = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(0),
  v.maxValue(BUNDLE_LIMITS.entries),
);
const name = v.pipe(v.string(), v.minLength(1), v.maxLength(255));
export const bundleManifest = v.pipe(
  v.strictObject({
    format: v.literal('llbundle'),
    schemaVersion: v.literal(1),
    appVersion: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    service: v.nullable(serviceIdSchema),
    songs: ids,
    missing: v.exactOptional(
      v.strictObject({
        songs: ids,
        media: v.pipe(
          v.array(mediaIdSchema),
          v.maxLength(BUNDLE_LIMITS.entries),
          v.check(list => new Set(list).size === list.length),
        ),
      }),
    ),
    labels: v.exactOptional(
      v.pipe(
        v.array(labelSchema),
        v.maxLength(BUNDLE_LIMITS.entries),
        uniqueNames('Duplicate label'),
      ),
    ),
  }),
  v.check(value => value.service !== null || value.songs.length > 0),
  v.check(({service, songs, missing}) => {
    if (!missing) return true;
    const included = new Set(songs);
    return (
      (service !== null || !missing.songs.length) &&
      missing.songs.every(id => !included.has(id))
    );
  }),
);

const operation = v.variant('kind', [
  v.strictObject({kind: v.literal('import')}),
  v.strictObject({kind: v.literal('service')}),
  v.strictObject({
    kind: v.literal('songs'),
    songs: v.pipe(ids, v.minLength(1)),
  }),
]);
const reply = v.variant('kind', [
  v.strictObject({kind: v.literal('cancelled')}),
  v.strictObject({
    kind: v.literal('failed'),
    reason: v.picklist(['invalid', 'size', 'file']),
  }),
  v.strictObject({
    kind: v.literal('exported'),
    name,
    missingMedia: v.exactOptional(count),
  }),
  v.strictObject({
    kind: v.literal('imported'),
    service: v.nullable(serviceIdSchema),
    songs: count,
    themes: count,
    themeFonts: v.exactOptional(v.array(nonBlankText)),
    media: count,
  }),
]);
export type BundleOperation = v.InferOutput<typeof operation>;
export type BundleReply = v.InferOutput<typeof reply>;
export function parseBundleOperation(value: unknown) {
  return parsePayload(operation, value);
}
export function parseBundleReply(value: unknown) {
  return parsePayload(reply, value);
}
export function parseBundleManifest(value: unknown) {
  return parsePayload(bundleManifest, value);
}

/** Only flat document folders and portable media leaf names can enter a bundle. */
export function bundlePath(path: string): boolean {
  if (
    path.length > BUNDLE_LIMITS.path ||
    /[<>:"\\|?*]/u.test(path) ||
    Array.from(path).some(char => char.charCodeAt(0) < 32)
  ) {
    return false;
  }
  if (path === 'bundle.json' || path === 'media.json') return true;
  const [folder, file, extra] = path.split('/');
  if (
    !file ||
    extra !== undefined ||
    /[. ]$/u.test(file) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(file)
  ) {
    return false;
  }
  if (folder === 'Media') return validMediaName(file);
  const extension =
    folder === 'Songs'
      ? '.llsong'
      : folder === 'Services'
        ? '.llservice'
        : folder === 'themes'
          ? '.lltheme'
          : null;
  return (
    extension !== null &&
    file.endsWith(extension) &&
    v.is(songIdSchema, file.slice(0, -extension.length))
  );
}
