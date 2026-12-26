import * as v from 'valibot';
import {songIdSchema} from '../common/ids';
import {parsePayload} from '../common/payload';

export const LIBRARY_FOLDER_LIMIT = 1000;
export const LIBRARY_FOLDER_NAME_LIMIT = 255;
export const LIBRARY_MOVE_LIMIT = 1000;
export const LIBRARY_SONGS_DRAG_MIME = 'application/x-llp-library-songs';

const WINDOWS_DEVICE =
  /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$)(?:\.|$)/iu;
const WINDOWS_FORBIDDEN = /[<>:"/\\|?*\p{Cc}\p{Cs}\u2028\u2029]/u;

/** The fault in a single Windows directory name, if any. */
export function libraryFolderNameFault(name: string) {
  if (name.trim() === '') return 'blank';
  if (name.length > LIBRARY_FOLDER_NAME_LIMIT) return 'long';
  if (WINDOWS_FORBIDDEN.test(name)) return 'characters';
  if (/[ .]$/u.test(name)) return 'ending';
  const device = name.split('.')[0]?.trimEnd() ?? '';
  if (WINDOWS_DEVICE.test(device) || name.toLowerCase() === '.deleted') {
    return 'reserved';
  }
  return undefined;
}

export const libraryFolderNameSchema = v.pipe(
  v.string(),
  v.check(name => libraryFolderNameFault(name) === undefined),
);

export const HYMN_FOLDER = 'hymns';
export function isHymnFolder(name: string): boolean {
  return name.toLowerCase() === HYMN_FOLDER;
}

export const folderSortSchema = v.picklist(['title', 'hymn']);
export type FolderSort = v.InferOutput<typeof folderSortSchema>;
export const folderSortsSchema = v.pipe(
  v.array(v.object({folder: libraryFolderNameSchema, sort: folderSortSchema})),
  v.maxLength(LIBRARY_FOLDER_LIMIT),
  v.check(rows => new Set(rows.map(row => row.folder)).size === rows.length),
);

const movedSongsSchema = v.pipe(
  v.array(songIdSchema),
  v.minLength(1),
  v.maxLength(LIBRARY_MOVE_LIMIT),
  v.check(songs => new Set(songs).size === songs.length),
);

export const libraryFolderEditSchemas = [
  v.object({
    type: v.literal('library.folder.restore'),
    name: libraryFolderNameSchema,
    sort: folderSortSchema,
    songs: v.pipe(
      v.array(songIdSchema),
      v.check(ids => new Set(ids).size === ids.length),
    ),
  }),
  v.object({
    type: v.literal('library.folder.distribute'),
    moves: v.pipe(
      v.array(
        v.object({
          id: songIdSchema,
          folder: v.nullable(libraryFolderNameSchema),
        }),
      ),
      v.minLength(1),
      v.maxLength(LIBRARY_MOVE_LIMIT),
      v.check(
        moves => new Set(moves.map(move => move.id)).size === moves.length,
      ),
    ),
  }),
  v.object({
    type: v.literal('library.folder.create'),
    name: libraryFolderNameSchema,
    sort: v.exactOptional(folderSortSchema),
  }),
  v.object({
    type: v.literal('library.folder.sort'),
    folder: libraryFolderNameSchema,
    sort: folderSortSchema,
  }),
  v.object({
    type: v.literal('library.folder.rename'),
    folder: libraryFolderNameSchema,
    name: libraryFolderNameSchema,
  }),
  v.object({
    type: v.literal('library.folder.delete'),
    folder: libraryFolderNameSchema,
    confirmed: v.boolean(),
  }),
  v.object({
    type: v.literal('library.folder.move'),
    folder: v.nullable(libraryFolderNameSchema),
    songs: movedSongsSchema,
  }),
] as const;

const foldersSchema = v.pipe(
  v.array(libraryFolderNameSchema),
  v.maxLength(LIBRARY_FOLDER_LIMIT),
  v.readonly(),
);

/** Checks the names of the folders sent by the library store. */
export function parseLibraryFolders(value: unknown) {
  return parsePayload(foldersSchema, value);
}

/** Reads the capped list of song ids from a library drag. */
export function readLibrarySongsDrag(text: string) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error: {field: '', message: 'Expected library drag JSON'},
    } as const;
  }
  return parsePayload(movedSongsSchema, value);
}
