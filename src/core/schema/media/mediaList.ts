import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {
  parseFile,
  serializeFile,
  type FileError,
  type FileFormat,
  type LoadedFile,
  type ReadonlyKnown,
} from '../common/fileFormat';
import {
  audioPlaylistIdSchema,
  mediaIdSchema,
  mediaPlaylistIdSchema,
} from '../common/ids';
import type {MigrationStep} from '../common/migration';
import {pictureAreaSchema, pictureFitSchema} from './picturePlace';
import {
  jsonObject,
  listWithUniqueIds,
  nonBlankText,
  nonNegativeInteger,
  percent,
  pixelCount,
  positiveInteger,
  positiveNumber,
  seconds,
  NAME_LIMIT,
} from '../common/primitives';

interface Range {
  readonly in?: number;
  readonly out?: number;
}

/** Bounds for whole-list IPC replies and media import batches. */
export const MEDIA_LIMITS = {
  items: 10_000,
  playlists: 1_000,
  playlistItems: 10_000,
  importBatch: 200,
  /** A name in the list. */
  name: NAME_LIMIT,
  /** The removed items the list remembers; the oldest go first. */
  removed: 1_000,
} as const;

/**
 * The name of a media item or a playlist, at most `MEDIA_LIMITS.name`
 * characters.
 */
export const mediaName = v.pipe(v.string(), v.maxLength(MEDIA_LIMITS.name));

/**
 * The playback properties of a media item: what happens at its end (loop or
 * stop), the in and out points and the speed, the picture fit and area,
 * whether the sound plays, and its volume. An absent property means its
 * default, and the in point must come before the out point.
 */
export const mediaPropsSchema = v.pipe(
  jsonObject({
    end: v.exactOptional(v.picklist(['loop', 'stop'])),
    in: v.exactOptional(seconds),
    out: v.exactOptional(seconds),
    speed: v.exactOptional(positiveNumber),
    fit: v.exactOptional(pictureFitSchema),
    area: v.exactOptional(pictureAreaSchema),
    audio: v.exactOptional(v.boolean()),
    volume: v.exactOptional(percent),
  }),
  v.forward(
    v.check(
      props => startsBeforeItEnds(props),
      'Expected the range to start before it ends',
    ),
    ['out'],
  ),
);

const mediaItemSchema = v.pipe(
  jsonObject({
    id: mediaIdSchema,
    bundleSource: v.exactOptional(mediaIdSchema),
    name: mediaName,
    kind: v.picklist(['video', 'image', 'audio']),
    internal: v.exactOptional(v.literal(true)),
    file: nonBlankText,
    size: nonNegativeInteger,
    duration: v.exactOptional(seconds),
    width: v.exactOptional(pixelCount),
    height: v.exactOptional(pixelCount),
    props: v.exactOptional(mediaPropsSchema),
  }),
  v.forward(
    v.check(
      ({duration, props}) =>
        isWithin(props?.in, duration, (start, end) => start < end),
      'Expected the range to start before the media ends',
    ),
    ['props', 'in'],
  ),
  v.forward(
    v.check(
      ({duration, props}) =>
        isWithin(props?.out, duration, (end, length) => end <= length),
      'Expected the range to end within the media',
    ),
    ['props', 'out'],
  ),
);

/** A playlist of video and image items, by media id, in play order. */
export const playlistSchema = jsonObject({
  id: mediaPlaylistIdSchema,
  name: mediaName,
  items: v.pipe(
    v.array(mediaIdSchema),
    v.maxLength(MEDIA_LIMITS.playlistItems),
  ),
});

/**
 * A playlist of audio items, by media id, in play order, with whether it
 * starts over at its end.
 */
export const audioPlaylistSchema = jsonObject({
  id: audioPlaylistIdSchema,
  name: mediaName,
  items: v.pipe(
    v.array(mediaIdSchema),
    v.maxLength(MEDIA_LIMITS.playlistItems),
  ),
  loop: v.boolean(),
});

/** One place of a removed item in a playlist: the item after it, and where. */
const occurrenceSchema = jsonObject({
  next: v.nullable(mediaIdSchema),
  ordinal: nonNegativeInteger,
  index: nonNegativeInteger,
});

/** The places of a removed item in one playlist. */
const membershipSchema = jsonObject({
  kind: v.picklist(['media', 'audio']),
  playlistId: v.union([mediaPlaylistIdSchema, audioPlaylistIdSchema]),
  occurrences: v.pipe(
    v.array(occurrenceSchema),
    v.maxLength(MEDIA_LIMITS.playlistItems),
  ),
});

/**
 * A media item that left the list, deleted or with its file gone from the
 * media folder, kept with its place in the list and in each playlist, so it
 * comes back as it was when its file is in the folder again.
 */
export const removedMediaSchema = jsonObject({
  item: mediaItemSchema,
  /** The file left the folder without an in-app deletion. */
  retired: v.exactOptional(v.literal(true)),
  index: nonNegativeInteger,
  next: v.nullable(mediaIdSchema),
  memberships: v.pipe(
    v.array(membershipSchema),
    v.maxLength(MEDIA_LIMITS.playlists * 2),
  ),
});

/**
 * The contents of `media.json`: every media item and both kinds of playlists,
 * each list with unique ids and within `MEDIA_LIMITS`, and the items that
 * left the list.
 */
export const mediaListSchema = jsonObject({
  format: v.literal('llmedia'),
  schemaVersion: positiveInteger,
  items: v.pipe(
    listWithUniqueIds(mediaItemSchema),
    v.maxLength(MEDIA_LIMITS.items),
  ),
  playlists: v.pipe(
    listWithUniqueIds(playlistSchema),
    v.maxLength(MEDIA_LIMITS.playlists),
  ),
  audioPlaylists: v.pipe(
    listWithUniqueIds(audioPlaylistSchema),
    v.maxLength(MEDIA_LIMITS.playlists),
  ),
  removed: v.exactOptional(
    v.pipe(v.array(removedMediaSchema), v.maxLength(MEDIA_LIMITS.removed)),
  ),
});

const mediaListMigrations: readonly MigrationStep[] = [];

const mediaListFormat: FileFormat<typeof mediaListSchema> = {
  format: 'llmedia',
  schema: mediaListSchema,
  migrations: mediaListMigrations,
};

/**
 * `media.json` in the 설정 folder: every media item and the playlists. It is
 * the only file that holds file paths.
 */
export type MediaList = ReadonlyKnown<v.InferOutput<typeof mediaListSchema>>;

/**
 * One media file. `file` is relative to the media folder when the file is in
 * it, and absolute otherwise. An absent property means its default.
 */
export type MediaItem = MediaList['items'][number];
/** A playlist of video and image items in `media.json`. */
export type MediaPlaylist = MediaList['playlists'][number];

/** A playlist of audio items in `media.json`. */
export type AudioPlaylist = MediaList['audioPlaylists'][number];

/** A media item that left the list, with its places, in `media.json`. */
export type RemovedMedia = NonNullable<MediaList['removed']>[number];

/** Reads the text of `media.json`; `file` names the file in errors. */
export function parseMediaList(
  text: string,
  file: string,
): Result<LoadedFile<MediaList>, FileError> {
  return parseFile(mediaListFormat, text, file);
}

/**
 * Writes the media list as the text of `media.json`; `file` names the file in
 * errors.
 */
export function serializeMediaList(
  mediaList: MediaList,
  file: string,
): Result<string, FileError> {
  return serializeFile(mediaListFormat, mediaList, file);
}

function startsBeforeItEnds({in: start = 0, out: end}: Range): boolean {
  return end === undefined || start < end;
}

function isWithin(
  time: number | undefined,
  duration: number | undefined,
  fits: (time: number, duration: number) => boolean,
): boolean {
  return time === undefined || duration === undefined || fits(time, duration);
}
