import {
  exactBibleBook,
  editionChapterCount,
  findBibleBooks,
  parseReference,
  reconcileReferenceFields,
  referenceFieldsState,
  selectedBook,
  type ReferenceBounds,
} from '@core/bible';
import type {BibleLookupApi} from '@contracts/ipc/bible';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {fullReferenceCandidate} from './referenceForm';
import {useBibleIndex} from './useBibleIndex';
import {useBibleLookup} from './useBibleLookup';
import type {ReferenceEntry} from './useReferenceEntry';

function loadingLookup(input: string, reply: unknown): boolean {
  return input.trim() !== '' && reply === null;
}

function ignorePreview(): void {
  return undefined;
}

/**
 * What the entry reads as: the book it names, the bounds of that book, the
 * state of every field, and three lookups. The book's lookup reads the file
 * index; a whole reference typed in the 책 field is looked up as it is
 * typed, so Enter sends it at once; the fields' passage is the one a submit
 * sends.
 */
export function useReferenceLookups({
  api,
  entry,
  initialBounds,
  keyboardPointed,
  onPreview,
  onAhead,
}: {
  readonly api: BibleLookupApi;
  readonly entry: ReferenceEntry;
  readonly initialBounds?: ReferenceBounds | undefined;
  /** The suggestion row the keyboard points at, whose book is read ahead. */
  readonly keyboardPointed: number;
  readonly onPreview: (passage: BibleLookupPassage) => void;
  readonly onAhead: ((passage: BibleLookupPassage) => void) | undefined;
}) {
  const {fields, setFields, recent, translation} = entry;
  const book = selectedBook(fields.book);
  const books = findBibleBooks(fields.book);
  const parsedBook = parseReference(fields.book);
  const metadataBook =
    exactBibleBook(fields.book) ??
    (parsedBook.ok ? parsedBook.value.book : (books[keyboardPointed] ?? book));
  const index = useBibleIndex(api, translation);
  const indexed =
    metadataBook === undefined ? undefined : index?.get(metadataBook.id);
  // NOTE(0913vision): A book the kept counts do not have, such as one that
  // the translation lacks, still asks the file for its bounds.
  const metadata = useBibleLookup({
    api,
    translation,
    input: indexed === undefined ? (metadataBook?.korean ?? '') : '',
    onPreview: ignorePreview,
  });
  const chapterNumber = /^\d+$/u.test(fields.chapter)
    ? Number(fields.chapter)
    : 0;
  const indexedBounds =
    indexed === undefined || metadataBook === undefined
      ? undefined
      : {bookId: metadataBook.id, chapterVerses: indexed};
  const counts = indexedBounds ?? metadata?.bounds;
  const chapterLimit =
    metadataBook && editionChapterCount(translation ?? '', metadataBook.id);
  const transferredBounds =
    metadata === null && initialBounds?.bookId === metadataBook?.id
      ? initialBounds
      : undefined;
  const bounds = counts
    ? {...counts, chapterLimit: counts.chapterVerses.length}
    : (transferredBounds ??
      (metadataBook && chapterLimit !== undefined
        ? {
            bookId: metadataBook.id,
            chapterVerses: [],
            ...(metadata ? {} : {chapterLimit}),
          }
        : undefined));
  const reconciled = reconcileReferenceFields(fields, bounds);
  if (reconciled !== fields) setFields(reconciled);
  const state = referenceFieldsState(reconciled, bounds);
  const fullReference = fullReferenceCandidate(reconciled.book, bounds);
  const ahead = useBibleLookup({
    api,
    translation,
    input: fullReference?.input ?? '',
    onPreview: onAhead ?? ignorePreview,
  });
  const input = recent?.ref ?? state.input;
  const reply = useBibleLookup({api, translation, input, onPreview});
  const passage = reply?.result.ok ? reply.result.value : undefined;
  const loadingBounds =
    metadataBook !== undefined && counts === undefined && metadata === null;
  // NOTE(0913vision): A book and a chapter with no verse ask for the whole
  // chapter.
  const chapterInput =
    fields.start === '' &&
    state.errors.chapter === undefined &&
    book !== undefined &&
    translation !== undefined
      ? `${book.korean} ${fields.chapter}`
      : null;
  return {
    books,
    metadataBook,
    bounds,
    loadingBounds,
    state,
    fullReference,
    ahead,
    /** What the fields, or the chosen recent passage, ask for. */
    input,
    reply,
    passage,
    searching:
      translation !== undefined &&
      (loadingBounds ||
        loadingLookup(input, reply) ||
        loadingLookup(fullReference?.input ?? '', ahead)),
    chapterInput,
    chapterNumber,
    lastVerse: bounds?.chapterVerses[chapterNumber - 1],
  };
}

/**
 * What useReferenceLookups returns: the book, its bounds, the state of every
 * field and the replies of the lookups.
 */
export type ReferenceLookups = ReturnType<typeof useReferenceLookups>;
