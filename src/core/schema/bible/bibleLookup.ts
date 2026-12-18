import * as v from 'valibot';
import type {ReadonlyKnown} from '../common/fileFormat';
import {translationIdSchema} from '../common/ids';
import {parsePayload, payloadObject, plainObject} from '../common/payload';
import {nonBlankText, positiveInteger} from '../common/primitives';

/**
 * Bounds of a Bible lookup and its answer: input and id lengths in characters,
 * books, chapters of a book, suggestions, verses, the characters of a verse,
 * and the lookups waiting.
 */
export const BIBLE_LOOKUP_LIMITS = {
  input: 256,
  translationId: 256,
  books: 66,
  chapters: 150,
  suggestions: 8,
  verses: 40_000,
  verseText: 20_000,
  pending: 8,
} as const;

const referenceText = v.pipe(
  v.string(),
  v.maxLength(BIBLE_LOOKUP_LIMITS.input),
);
const translationId = v.pipe(
  translationIdSchema,
  v.maxLength(BIBLE_LOOKUP_LIMITS.translationId),
);
const requestSchema = payloadObject({
  translation: translationId,
  input: referenceText,
});
/** The verse count of each chapter of one book. */
const bookBoundsSchema = payloadObject({
  bookId: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.books)),
  chapterVerses: v.pipe(
    v.array(v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.verses))),
    v.minLength(1),
    v.maxLength(BIBLE_LOOKUP_LIMITS.chapters),
  ),
});
const indexRequestSchema = payloadObject({translation: translationId});
const indexSchema = payloadObject({
  translation: translationId,
  books: v.pipe(
    v.array(bookBoundsSchema),
    v.maxLength(BIBLE_LOOKUP_LIMITS.books),
  ),
});

export const bibleVerseTextSchema = v.pipe(
  v.string(),
  v.maxLength(BIBLE_LOOKUP_LIMITS.verseText),
);

export const joinedVerseEndSchema = v.pipe(
  positiveInteger,
  v.maxValue(BIBLE_LOOKUP_LIMITS.verses),
);

export function hasOrderedVerseRange({
  verse,
  endVerse,
}: {
  readonly verse: number;
  readonly endVerse?: number | undefined;
}): boolean {
  return endVerse === undefined || endVerse > verse;
}

const passageVerseSchema = v.pipe(
  payloadObject({
    chapter: positiveInteger,
    verse: positiveInteger,
    endVerse: v.exactOptional(joinedVerseEndSchema),
    text: bibleVerseTextSchema,
  }),
  v.forward(
    v.check(
      value => hasOrderedVerseRange(value),
      'Expected endVerse after verse',
    ),
    ['endVerse'],
  ),
);
/**
 * A passage a lookup found: the translation, the reference as typed and as
 * shown, an optional translation label, and its verses with their chapter and
 * verse numbers.
 */
export const bibleLookupPassageSchema = payloadObject({
  translation: translationId,
  ref: referenceText,
  displayRef: referenceText,
  translationLabel: v.exactOptional(
    v.pipe(nonBlankText, v.maxLength(BIBLE_LOOKUP_LIMITS.input)),
  ),
  verses: v.pipe(
    v.array(passageVerseSchema),
    v.minLength(1),
    v.maxLength(BIBLE_LOOKUP_LIMITS.verses),
  ),
});
const problemSchema = payloadObject({
  code: v.picklist([
    'syntax',
    'unknownBook',
    'ambiguousBook',
    'missingBook',
    'chapter',
    'verse',
    'reversed',
    'omitted',
    'translation',
  ]),
  message: referenceText,
});
const replySchema = payloadObject({
  input: referenceText,
  translation: translationId,
  effectiveTranslation: v.exactOptional(translationId),
  chapterBounds: v.exactOptional(
    payloadObject({
      bookId: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.books)),
      chapter: v.pipe(
        positiveInteger,
        v.maxValue(BIBLE_LOOKUP_LIMITS.chapters),
      ),
      verses: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.verses)),
    }),
  ),
  bounds: v.exactOptional(bookBoundsSchema),
  suggestions: v.pipe(
    v.array(
      payloadObject({
        bookId: v.pipe(positiveInteger, v.maxValue(BIBLE_LOOKUP_LIMITS.books)),
        name: referenceText,
        input: referenceText,
        resolved: v.exactOptional(
          payloadObject({
            ref: v.pipe(nonBlankText, v.maxLength(BIBLE_LOOKUP_LIMITS.input)),
            verseCount: v.pipe(
              positiveInteger,
              v.maxValue(BIBLE_LOOKUP_LIMITS.verses),
            ),
          }),
        ),
      }),
    ),
    v.maxLength(BIBLE_LOOKUP_LIMITS.suggestions),
  ),
  result: v.pipe(
    plainObject,
    v.variant('ok', [
      v.object({ok: v.literal(true), value: bibleLookupPassageSchema}),
      v.object({ok: v.literal(false), error: problemSchema}),
    ]),
  ),
});

/** A lookup of the reference text `input` in one translation. */
export type BibleLookupRequest = Readonly<v.InferOutput<typeof requestSchema>>;
/**
 * The answer to a lookup: the `input` and translation it answers, the passage
 * or the problem in `result`, and suggestions and chapter bounds that help to
 * complete the input.
 */
export type BibleLookupReply = ReadonlyKnown<v.InferOutput<typeof replySchema>>;
/** A passage that a lookup found. */
export type BibleLookupPassage = ReadonlyKnown<
  v.InferOutput<typeof bibleLookupPassageSchema>
>;

/** Asks for the verse counts of every book in one translation. */
export type BibleIndexRequest = Readonly<
  v.InferOutput<typeof indexRequestSchema>
>;
/**
 * The verse counts of every book in one translation, small enough for a
 * window to keep, so checking a typed reference needs no lookup.
 */
export type BibleIndex = ReadonlyKnown<v.InferOutput<typeof indexSchema>>;

/** Checks a request for the verse counts of a translation. */
export function parseBibleIndexRequest(value: unknown) {
  return parsePayload(indexRequestSchema, value);
}

/** Rejects verse counts belonging to another translation. */
export function parseBibleIndex(request: BibleIndexRequest, value: unknown) {
  const parsed = parsePayload(indexSchema, value);
  if (!parsed.ok) return parsed;
  if (parsed.value.translation !== request.translation) {
    return {
      ok: false,
      error: {
        field: 'translation',
        message: 'The index names another translation',
      },
    } as const;
  }
  return parsed;
}

/** Checks a Bible lookup request. */
export function parseBibleLookupRequest(value: unknown) {
  return parsePayload(requestSchema, value);
}

/** Rejects replies belonging to another input or translation. */
export function parseBibleLookupReply(
  request: BibleLookupRequest,
  value: unknown,
) {
  const parsed = parsePayload(replySchema, value);
  if (!parsed.ok) return parsed;
  const reply = parsed.value;
  if (
    reply.input !== request.input ||
    reply.translation !== request.translation ||
    (reply.effectiveTranslation !== undefined &&
      reply.effectiveTranslation !== request.translation) ||
    (reply.result.ok && reply.result.value.translation !== request.translation)
  ) {
    return {
      ok: false,
      error: {field: 'translation', message: 'The reply names another lookup'},
    } as const;
  }
  return parsed;
}
