import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {checkPart, type ReadonlyKnown} from '../common/fileFormat';
import {serviceIdSchema, songIdSchema, templateIdSchema} from '../common/ids';
import {payloadObject, type PayloadError} from '../common/payload';
import {nonNegativeInteger, positiveInteger} from '../common/primitives';
import {serviceSchema, templateSchema} from './service';
import {songSchema} from '../songs/song';
import {libraryFolderNameSchema} from '../songs/libraryFolders';
import {hymnSchema} from '../songs/hymn';

/**
 * A document's revision in the main process: 1 when it is read at launch, and
 * one more with every change the main process applies to it. It isn't stored
 * in the file.
 */
export const revisionSchema = v.pipe(positiveInteger, v.flavor('Revision'));

/** A document's revision number; see {@link revisionSchema}. */
export type Revision = v.InferOutput<typeof revisionSchema>;

/**
 * Whether a window may change a document: `readOnly` when a newer app version
 * wrote its file.
 */
export const accessSchema = v.picklist(['editable', 'readOnly']);

const songDocumentSchema = payloadObject({
  song: songSchema,
  revision: revisionSchema,
  access: accessSchema,
});

const serviceDocumentSchema = payloadObject({
  service: serviceSchema,
  revision: revisionSchema,
  access: accessSchema,
});

const templateDocumentSchema = payloadObject({
  template: templateSchema,
  revision: revisionSchema,
  access: accessSchema,
});

const librarySongSchema = payloadObject({
  id: songIdSchema,
  title: v.string(),
  score: v.exactOptional(v.literal(true)),
  slideCount: nonNegativeInteger,
  access: accessSchema,
  usedBy: v.array(payloadObject({id: serviceIdSchema, name: v.string()})),
  folder: v.exactOptional(libraryFolderNameSchema),
  hymn: v.exactOptional(hymnSchema),
});

/** The most items a list row counts; main reports no more than this. */
export const ENTRY_ITEM_COUNT_MAX = 10_000;

const itemCountSchema = v.exactOptional(
  v.pipe(nonNegativeInteger, v.maxValue(ENTRY_ITEM_COUNT_MAX)),
);

/** The last millisecond representable by Date, measured from the Unix epoch. */
export const ENTRY_SAVED_AT_MAX = 8_640_000_000_000_000;

const savedAtSchema = v.exactOptional(
  v.pipe(nonNegativeInteger, v.maxValue(ENTRY_SAVED_AT_MAX)),
);

const serviceEntrySchema = payloadObject({
  id: serviceIdSchema,
  name: v.string(),
  access: accessSchema,
  itemCount: itemCountSchema,
  savedAt: savedAtSchema,
});

const templateEntrySchema = payloadObject({
  id: templateIdSchema,
  name: v.string(),
  access: accessSchema,
  itemCount: itemCountSchema,
  savedAt: savedAtSchema,
});

const SAME_ID = 'The document has another id than the change names';

const songChangeSchema = v.pipe(
  payloadObject({
    songId: songIdSchema,
    document: v.nullable(songDocumentSchema),
    external: v.optional(v.literal(true)),
    conflict: v.optional(v.literal(true)),
  }),
  v.forward(
    v.check(
      ({songId, document}) => document === null || document.song.id === songId,
      SAME_ID,
    ),
    ['document'],
  ),
);

const serviceChangeSchema = v.pipe(
  payloadObject({
    serviceId: serviceIdSchema,
    document: v.nullable(serviceDocumentSchema),
  }),
  v.forward(
    v.check(
      ({serviceId, document}) =>
        document === null || document.service.id === serviceId,
      SAME_ID,
    ),
    ['document'],
  ),
);

const templateChangeSchema = v.pipe(
  payloadObject({
    templateId: templateIdSchema,
    document: v.nullable(templateDocumentSchema),
  }),
  v.forward(
    v.check(
      ({templateId, document}) =>
        document === null || document.template.id === templateId,
      SAME_ID,
    ),
    ['document'],
  ),
);

/**
 * A song as a window edits it: the file's content, its revision, and whether
 * a newer app version wrote it, which makes it read-only.
 */
export type SongDocument = ReadonlyKnown<
  v.InferOutput<typeof songDocumentSchema>
>;

/** A 예배 순서 as a window edits it, like {@link SongDocument}. */
export type ServiceDocument = ReadonlyKnown<
  v.InferOutput<typeof serviceDocumentSchema>
>;

/** A 템플릿 as a window edits it, like {@link SongDocument}. */
export type TemplateDocument = ReadonlyKnown<
  v.InferOutput<typeof templateDocumentSchema>
>;

/**
 * One row of the 라이브러리: what the list shows, and the 예배 순서 that use
 * the song (the "예배 2곳" tag and its tooltip).
 */
export type LibrarySong = ReadonlyKnown<
  v.InferOutput<typeof librarySongSchema>
>;

/**
 * One 예배 순서 of the list that switches the open one. `itemCount` is how
 * many items it has, headers not counted, as the 새 예배 list shows it.
 */
export type ServiceEntry = ReadonlyKnown<
  v.InferOutput<typeof serviceEntrySchema>
>;

/** One 템플릿, with `itemCount` counted as for a 예배 순서. */
export type TemplateEntry = ReadonlyKnown<
  v.InferOutput<typeof templateEntrySchema>
>;

/**
 * A song that changed, with its new revision, or `null` when it was deleted.
 * The window that sent the edit recognizes its own change by the revision in
 * the edit's answer.
 */
export type SongChange = ReadonlyKnown<v.InferOutput<typeof songChangeSchema>>;

/**
 * A 예배 순서 that changed, with its new revision, or `null` when it was deleted;
 * see {@link SongChange}.
 */
export type ServiceChange = ReadonlyKnown<
  v.InferOutput<typeof serviceChangeSchema>
>;

/**
 * A 템플릿 that changed, with its new revision, or `null` when it was deleted; see
 * {@link SongChange}.
 */
export type TemplateChange = ReadonlyKnown<
  v.InferOutput<typeof templateChangeSchema>
>;

function checker<TSchema extends v.GenericSchema>(schema: TSchema) {
  return (value: unknown): Result<v.InferOutput<TSchema>, PayloadError> =>
    checkPart(schema, value);
}

function listChecker<TSchema extends v.GenericSchema>(schema: TSchema) {
  const list = v.array(schema);
  return (
    value: unknown,
  ): Result<ReadonlyArray<v.InferOutput<TSchema>>, PayloadError> =>
    checkPart(list, value);
}

function nullableChecker<TSchema extends v.GenericSchema>(schema: TSchema) {
  const check = checker(schema);
  return (
    value: unknown,
  ): Result<v.InferOutput<TSchema> | null, PayloadError> =>
    value === null ? {ok: true, value: null} : check(value);
}

/** Checks a `songs:document:get` answer: the song, or `null` for none. */
export const parseSongDocument = nullableChecker(songDocumentSchema);

/** Checks a `services:document:get` answer. */
export const parseServiceDocument = nullableChecker(serviceDocumentSchema);

/** Checks a `templates:document:get` answer. */
export const parseTemplateDocument = nullableChecker(templateDocumentSchema);

/** Checks a `songs:list` answer or a `songs:list:changed` push. */
export const parseLibrarySongs = listChecker(librarySongSchema);

/** Checks a `services:list` answer or a `services:list:changed` push. */
export const parseServiceEntries = listChecker(serviceEntrySchema);

/** Checks a `templates:list` answer or a `templates:list:changed` push. */
export const parseTemplateEntries = listChecker(templateEntrySchema);

/** Checks a `songs:document:changed` push. */
export const parseSongChange = checker(songChangeSchema);

/** Checks a `services:document:changed` push. */
export const parseServiceChange = checker(serviceChangeSchema);

/** Checks a `templates:document:changed` push. */
export const parseTemplateChange = checker(templateChangeSchema);
