import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {
  editFailureSchema,
  editSuccessSchema,
  type EditFailure,
  type EditSuccess,
} from '../services/contentEdit';
import {revisionSchema} from '../services/contentDocuments';
import {checkPart, type ReadonlyKnown} from '../common/fileFormat';
import {
  audioPlaylistIdSchema,
  mediaIdSchema,
  mediaPlaylistIdSchema,
} from '../common/ids';
import {
  audioPlaylistSchema,
  mediaListSchema,
  mediaName,
  mediaPropsSchema,
  playlistSchema,
  MEDIA_LIMITS,
} from './mediaList';
import {payloadObject, plainObject, type PayloadError} from '../common/payload';
import {nonBlankText, percent} from '../common/primitives';
import {settingsDocumentSchema} from '../app/settingsDocuments';
import {preserveUnknownFields} from '../common/preserveUnknown';

import {MEDIA_FOLDER_LIMIT, mediaFolderPath, validMediaName} from './mediaPath';

const playlistRefSchema = v.pipe(
  plainObject,
  v.variant('kind', [
    v.object({kind: v.literal('media'), id: mediaPlaylistIdSchema}),
    v.object({kind: v.literal('audio'), id: audioPlaylistIdSchema}),
  ]),
);

const playlistValueSchema = v.pipe(
  plainObject,
  v.variant('kind', [
    v.object({kind: v.literal('media'), value: playlistSchema}),
    v.object({kind: v.literal('audio'), value: audioPlaylistSchema}),
  ]),
);

const propertiesChangeSchema = v.pipe(
  payloadObject({
    name: v.exactOptional(mediaName),
    props: v.exactOptional(mediaPropsSchema),
  }),
  v.check(
    ({name, props}) => name !== undefined || props !== undefined,
    'Expected a name, playback properties, or both',
  ),
);

const destination = v.union([v.literal(''), mediaFolderPath]);
const folderCommand = v.variant('kind', [
  v.object({kind: v.literal('create'), parent: destination}),
  v.object({
    kind: v.literal('rename'),
    folder: mediaFolderPath,
    name: v.pipe(v.string(), v.check(validMediaName)),
  }),
  v.object({kind: v.literal('delete'), folder: mediaFolderPath}),
  v.object({kind: v.literal('restore'), folder: mediaFolderPath}),
  v.object({
    kind: v.literal('move'),
    folder: destination,
    ids: v.pipe(
      v.array(mediaIdSchema),
      v.minLength(1),
      v.maxLength(MEDIA_LIMITS.items),
    ),
  }),
  v.object({kind: v.literal('replay'), token: v.pipe(v.string(), v.uuid())}),
]);
export type FolderCommand = ReadonlyKnown<v.InferOutput<typeof folderCommand>>;

const mediaEditSchema = v.pipe(
  plainObject,
  v.variant('type', [
    v.object({
      type: v.literal('media.playlist.create'),
      kind: v.picklist(['media', 'audio']),
    }),
    v.object({
      type: v.literal('media.playlist.update'),
      playlist: playlistValueSchema,
      baseRevision: revisionSchema,
    }),
    v.object({
      type: v.literal('media.playlist.delete'),
      playlist: playlistRefSchema,
    }),
    v.object({
      type: v.literal('media.properties.update'),
      mediaId: mediaIdSchema,
      changes: propertiesChangeSchema,
      baseRevision: revisionSchema,
    }),
    v.object({type: v.literal('media.duplicate'), mediaId: mediaIdSchema}),
    v.object({
      type: v.literal('media.playlist.duplicate'),
      playlist: playlistRefSchema,
    }),
    v.object({type: v.literal('media.relink'), mediaId: mediaIdSchema}),
    v.object({type: v.literal('media.delete'), mediaId: mediaIdSchema}),
    v.object({
      type: v.literal('media.folder'),
      command: folderCommand,
      baseRevision: revisionSchema,
    }),
    v.object({type: v.literal('media.undoDelete')}),
    v.object({type: v.literal('media.redoDelete')}),
    v.object({type: v.literal('media.import.cancel'), mediaId: mediaIdSchema}),
  ]),
);

const importRequestSchema = payloadObject({
  source: v.pipe(
    plainObject,
    v.variant('kind', [
      v.object({kind: v.literal('dialog')}),
      v.object({
        kind: v.literal('files'),
        paths: v.pipe(
          v.array(nonBlankText),
          v.minLength(1),
          v.maxLength(MEDIA_LIMITS.importBatch),
        ),
      }),
    ]),
  ),
  playlist: v.nullable(playlistRefSchema),
  folder: v.exactOptional(mediaFolderPath),
});

const jobFields = {mediaId: mediaIdSchema, fileName: nonBlankText};
const importProgressSchema = v.pipe(
  plainObject,
  v.variant('phase', [
    v.object({...jobFields, phase: v.literal('queued'), percent: v.literal(0)}),
    v.object({...jobFields, phase: v.literal('copying'), percent}),
    v.object({...jobFields, phase: v.literal('analysing'), percent}),
    v.object({
      ...jobFields,
      phase: v.literal('complete'),
      percent: v.literal(100),
    }),
    v.object({
      ...jobFields,
      phase: v.literal('failed'),
      percent,
      message: nonBlankText,
    }),
    v.object({...jobFields, phase: v.literal('cancelled'), percent}),
  ]),
);

const mediaDocument = v.pipe(
  plainObject,
  v.object({
    ...settingsDocumentSchema('media', mediaListSchema).entries,
    /** Files moved on disk in this revision retain their thumbnail identity. */
    moved: v.exactOptional(
      v.pipe(v.array(mediaIdSchema), v.maxLength(MEDIA_LIMITS.items)),
    ),
    occupied: v.exactOptional(
      v.pipe(v.array(mediaFolderPath), v.maxLength(MEDIA_FOLDER_LIMIT)),
    ),
    folders: v.exactOptional(
      v.pipe(v.array(mediaFolderPath), v.maxLength(MEDIA_FOLDER_LIMIT)),
    ),
  }),
);

function replySchema<TValue extends v.GenericSchema>(value: TValue) {
  return v.pipe(
    plainObject,
    v.variant('ok', [
      v.object({ok: v.literal(true), value}),
      v.object({ok: v.literal(false), error: editFailureSchema}),
    ]),
  );
}

const mediaEditResultSchema = replySchema(v.nullable(editSuccessSchema));
const mediaImportResultSchema = replySchema(
  v.pipe(
    v.array(importProgressSchema),
    v.maxLength(MEDIA_LIMITS.importBatch),
    v.check(
      jobs => new Set(jobs.map(({mediaId}) => mediaId)).size === jobs.length,
      'Another import job already has this media id',
    ),
  ),
);

/** The media list with its revision, as the media calls send and receive it. */
export type MediaDocument = ReadonlyKnown<v.InferOutput<typeof mediaDocument>>;
/**
 * A change to the media list that a window asks main for: playlists, media
 * properties, duplicates, relink, delete and its undo, or an import cancel.
 */
export type MediaEdit = ReadonlyKnown<v.InferOutput<typeof mediaEditSchema>>;
/**
 * A request to import files, from the file dialog or from 1 to 200 given
 * paths, into a playlist or, with null, only into the library.
 */
export type MediaImportRequest = ReadonlyKnown<
  v.InferOutput<typeof importRequestSchema>
>;

/** The reserved media id identifies a copy job before it joins the library. */
export type MediaImportProgress = ReadonlyKnown<
  v.InferOutput<typeof importProgressSchema>
>;

/**
 * The success id names the affected entity; revision belongs to the whole
 * media list. Null success cancels a relink dialog or copy job.
 */
export type MediaEditResult = Result<EditSuccess | null, EditFailure>;

/** An empty success means the import dialog was cancelled. */
export type MediaImportResult = Result<
  readonly MediaImportProgress[],
  EditFailure
>;

/** The answer to a media call that fails its check: refused, never applied. */
export function refuseInvalidMediaEdit({message}: PayloadError) {
  return {ok: false, error: {reason: 'invalid', message}} as const;
}

/** Checks a media document that arrived over IPC. */
export function parseMediaDocument(value: unknown) {
  return checkPart(mediaDocument, value);
}

/** Retains current unknown fields on media and playlists identified by their stable IDs. */
export function mergeMediaDocument(
  current: MediaDocument,
  value: unknown,
  moved: MediaDocument['moved'] = [],
) {
  return parseMediaDocument({
    ...current,
    ...(current.moved === undefined && moved.length === 0 ? {} : {moved}),
    value: preserveUnknownFields(mediaListSchema, current.value, value),
    revision: current.revision + 1,
  });
}

/** Checks a media edit that arrived over IPC. */
export function parseMediaEdit(value: unknown) {
  return checkPart(mediaEditSchema, value);
}

/** Checks an import request that arrived over IPC. */
export function parseMediaImportRequest(value: unknown) {
  return checkPart(importRequestSchema, value);
}

/** Checks the progress of one import job that arrived over IPC. */
export function parseMediaImportProgress(value: unknown) {
  return checkPart(importProgressSchema, value);
}

/** Checks the answer to a media edit that arrived over IPC. */
export function parseMediaEditResult(value: unknown) {
  return checkPart(mediaEditResultSchema, value);
}

/** Checks the answer to an import request that arrived over IPC. */
export function parseMediaImportResult(value: unknown) {
  return checkPart(mediaImportResultSchema, value);
}
