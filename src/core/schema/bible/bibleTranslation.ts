import * as v from 'valibot';
import type {Result} from '@core/common/result';
import {
  parseFile,
  type FileError,
  type FileFormat,
  type LoadedFile,
  type ReadonlyKnown,
} from '../common/fileFormat';
import {translationIdSchema} from '../common/ids';
import {isLanguageTag} from '../common/languageTag';
import {jsonObject, nonBlankText, positiveInteger} from '../common/primitives';
import {
  numberedBibleVerseSchema,
  validJoinedVerses,
} from './numberedBibleChapter';

const LAST_BOOK_ID = 66;
const retrievedDate = v.pipe(
  v.string(),
  v.isoDate(),
  v.check(value => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, 'Expected a date that exists in the calendar'),
);

const bookSchema = jsonObject({
  id: v.pipe(positiveInteger, v.maxValue(LAST_BOOK_ID)),
  chapters: v.pipe(
    v.array(
      v.pipe(
        v.array(numberedBibleVerseSchema),
        v.minLength(1),
        v.check(
          slots => validJoinedVerses(slots),
          'Invalid joined verse slots',
        ),
      ),
    ),
    v.minLength(1),
  ),
});

/**
 * The fields that a `.llbible` file and its header share: id, names, language,
 * and where the text came from.
 */
export const bibleTranslationMetadata = {
  id: v.pipe(
    translationIdSchema,
    v.check(
      id => id === id.toLowerCase(),
      'Expected a lowercase translation id',
    ),
  ),
  name: nonBlankText,
  shortName: nonBlankText,
  language: v.pipe(
    v.string(),
    v.check(isLanguageTag, 'Expected a BCP 47 language tag'),
  ),
  source: jsonObject({
    title: nonBlankText,
    publisher: nonBlankText,
    url: v.pipe(
      v.string(),
      v.url(),
      v.regex(/^https?:/i, 'Expected an HTTP or HTTPS source URL'),
    ),
    license: nonBlankText,
    retrieved: retrievedDate,
  }),
};

const bibleTranslationSchema = jsonObject({
  format: v.literal('llbible'),
  schemaVersion: positiveInteger,
  ...bibleTranslationMetadata,
  books: v.pipe(
    v.array(bookSchema),
    v.maxLength(LAST_BOOK_ID),
    v.checkItems(
      (book, index, books) =>
        index === 0 || (books[index - 1]?.id ?? 0) < book.id,
      'Book ids must be in strictly increasing order',
    ),
  ),
});

const bibleTranslationFormat: FileFormat<typeof bibleTranslationSchema> = {
  format: 'llbible',
  schema: bibleTranslationSchema,
  migrations: [],
};

/** One installed `.llbible` translation file. */
export type BibleTranslationFile = ReadonlyKnown<
  v.InferOutput<typeof bibleTranslationSchema>
>;

/**
 * Reads the whole-file JSON form of a translation (schema version 1), which the
 * build-time converter takes. `file` names it in errors.
 */
export function parseBibleTranslation(
  text: string,
  file: string,
): Result<LoadedFile<BibleTranslationFile>, FileError> {
  return parseFile(bibleTranslationFormat, text, file);
}
