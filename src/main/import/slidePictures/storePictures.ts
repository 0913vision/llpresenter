import {THEME_CANVAS} from '@core/schema/screens/screens';
import {randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile, mkdir, readFile, rm, stat} from 'node:fs/promises';
import {basename, extname, join} from 'node:path';
import {
  IMPORTED_FOLDER,
  importedSlideFile,
  powerpointBackgroundName,
} from '@core/media';
import {pictureFileName, mediaStem} from '@core/schema/media/mediaPath';
import {realPathInside} from '../../base/files/insideRoots';
import {freePath} from '../../base/files/freePath';
import {createMediaId, type MediaId} from '@core/schema/common/ids';
import type {MediaItem} from '@core/schema/media/mediaList';
import type {MediaStore} from '../../store/media/mediaStore';
import {sameImage} from './matchImage';
import {pictureSizeOf} from './pictureSize';

const ATTEMPTS = 3;

/**
 * The parts of the media store that picture import uses: finding an item, its
 * file, the media folder, and adding an item.
 */
export type PictureStore = Pick<
  MediaStore,
  'get' | 'fileOf' | 'folder' | 'add'
>;

/** The picture of the media list that has the same file. */
async function samePicture(
  media: PictureStore,
  path: string,
): Promise<MediaId | null> {
  const {size} = await stat(path);
  for (const item of media.get().value.items) {
    if (item.kind !== 'image' || item.internal || item.size !== size) continue;
    const file = media.fileOf(item.id);
    if (file !== null && (await sameImage(path, file))) return item.id;
  }
  return null;
}

async function pixelsOf(
  path: string,
): Promise<{readonly width: number; readonly height: number}> {
  const size = pictureSizeOf(await readFile(path));
  if (size === null) throw new Error('Not a picture that can be shown');
  return size;
}

/** Copies pictures into the media list, in one change of it. */
async function addPictures(
  media: PictureStore,
  folder: string,
  pictures: ReadonlyArray<{
    readonly path: string;
    readonly item: Pick<MediaItem, 'name' | 'internal' | 'width' | 'height'>;
  }>,
): Promise<readonly MediaId[]> {
  if (pictures.length === 0) return [];
  await mkdir(folder, {recursive: true});
  if (
    folder !== media.folder &&
    (await realPathInside(folder, [media.folder])) === null
  ) {
    throw new Error('Unsafe slide picture folder');
  }
  const created: string[] = [];
  let applied = false;
  try {
    const reserved = new Set<string>();
    const copies = await Promise.allSettled(
      pictures.map(async ({path, item}) => {
        const id = createMediaId(randomUUID());
        const extension = extname(path).toLowerCase();
        const slide = item.internal ? importedSlideFile(id, extension) : null;
        const target =
          slide !== null
            ? join(media.folder, slide)
            : await freePath(
                media.folder,
                pictureFileName(item.name) + extension,
                reserved,
              );
        if (target === null) throw new Error('No free picture filename');
        const file = slide ?? basename(target);
        await copyFile(path, target, constants.COPYFILE_EXCL);
        created.push(target);
        const {size} = await stat(target);
        return {
          ...item,
          name: item.internal ? item.name : mediaStem(file),
          id,
          kind: 'image' as const,
          file,
          size,
        };
      }),
    );
    const items = copies.flatMap(result =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
    if (items.length !== pictures.length) throw new Error('Copy failed');
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const result = await media.add(
        {items, baseRevision: media.get().revision},
        null,
      );
      if (result.ok) {
        applied = true;
        return items.map(item => item.id);
      }
      if (result.error.reason === 'write-failed') {
        applied = true;
        throw new Error('Media save failed');
      }
      if (result.error.reason !== 'stale') {
        throw new Error(result.error.message);
      }
    }
    throw new Error('Media changed while importing');
  } finally {
    if (!applied) {
      await Promise.all(created.map(path => rm(path, {force: true})));
    }
  }
}

/** Keeps pictures that only the slides made of them use. */
export async function storeSlidePictures(
  media: PictureStore,
  paths: readonly string[],
): Promise<readonly MediaId[]> {
  return addPictures(
    media,
    join(media.folder, IMPORTED_FOLDER),
    paths.map(path => ({
      path,
      item: {name: '', internal: true as const, ...THEME_CANVAS},
    })),
  );
}

async function findSame(
  path: string,
  among: readonly string[],
): Promise<string | undefined> {
  for (const other of among) if (await sameImage(path, other)) return other;
  return undefined;
}

/**
 * The media of backgrounds: a picture that the list has already, or a new one
 * named after the song.
 */
export async function storeBackgrounds(
  media: PictureStore,
  paths: readonly string[],
  title: string,
): Promise<readonly MediaId[]> {
  const ids = new Map<string, MediaId>();
  const same = new Map<string, string>();
  const missing: string[] = [];
  for (const path of paths) {
    const id = await samePicture(media, path);
    if (id !== null) {
      ids.set(path, id);
      continue;
    }
    const earlier = await findSame(path, missing);
    if (earlier === undefined) missing.push(path);
    else same.set(path, earlier);
  }

  const pictures = await Promise.all(
    missing.map(async path => ({path, size: await pixelsOf(path)})),
  );
  const added = await addPictures(
    media,
    media.folder,
    pictures.map(({path, size}) => {
      const name = powerpointBackgroundName(title, []);

      return {path, item: {name, ...size}};
    }),
  );
  for (const [index, id] of added.entries()) {
    const path = missing[index];
    if (path !== undefined) ids.set(path, id);
  }
  return paths.flatMap(path => ids.get(same.get(path) ?? path) ?? []);
}
