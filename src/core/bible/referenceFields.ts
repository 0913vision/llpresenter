import {exactBibleBook, findBibleBooks} from './bibleMatching';

/** The chapter list and the verse counts that have been read so far. */
export interface ReferenceBounds {
  readonly bookId: number;
  readonly chapterVerses: ReadonlyArray<number | undefined>;
  readonly chapterLimit?: number;
}

/** The four boxes of the reference field, as typed. */
export interface ReferenceFields {
  readonly book: string;
  readonly chapter: string;
  readonly start: string;
  readonly end: string;
}

/** The name of one box of the reference field. */
export type ReferencePart = keyof ReferenceFields;

/** The reference field with every box empty. */
export const EMPTY_REFERENCE: ReferenceFields = {
  book: '',
  chapter: '',
  start: '',
  end: '',
};

/** The book the typed text names: an exact match, or the only candidate. */
export function selectedBook(input: string) {
  const candidates = findBibleBooks(input);
  return (
    exactBibleBook(input) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}

/** What the 장, 시작절 and 끝절 boxes say until the verse counts arrive. */
export const LOADING_CHAPTER = '장 정보 불러오는 중';

/**
 * What a number out of its range says, as "1~50 중에서 입력하십시오." (the range to
 * type, for the 장 and the 절 alike).
 */
function rangeReason(first: number, last: number): string {
  return `${first}~${last} 중에서 입력하십시오.`;
}

function positiveNumber(input: string): number | undefined {
  const value = /^\d+$/u.test(input) ? Number(input) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

type Book = NonNullable<ReturnType<typeof selectedBook>>;

/** What is wrong with the 장: none, out of the book, not loaded, or not in the translation. */
function chapterError(
  book: Book | undefined,
  chapter: number | undefined,
  bounds: ReferenceBounds | undefined,
): string | undefined {
  const limit = bounds?.chapterLimit ?? book?.chapters;
  if (limit && (!chapter || chapter > limit)) {
    return rangeReason(1, limit);
  }
  if (!chapter) return '올바른 장을 입력하십시오.';
  if (!bounds) return LOADING_CHAPTER;
  if (bounds.chapterLimit === undefined && !bounds.chapterVerses[chapter - 1]) {
    return '역본에 없는 장';
  }
  return undefined;
}

/** What is wrong with the 시작절: none, or out of the chapter's verses. */
function startError(
  start: number | undefined,
  verseCount: number | undefined,
): string | undefined {
  if (verseCount !== undefined && (!start || start > verseCount)) {
    return rangeReason(1, verseCount);
  }
  if (!start) return '올바른 시작 절을 입력하십시오.';
  return verseCount === undefined ? LOADING_CHAPTER : undefined;
}

/** What is wrong with the 끝절: none, before the start, or past the last verse. */
function endError(
  start: number | undefined,
  end: number | undefined,
  verseCount: number | undefined,
): string | undefined {
  if (
    verseCount !== undefined &&
    (end === undefined ||
      (start !== undefined && end < start) ||
      end > verseCount)
  ) {
    return rangeReason(Math.min(start ?? 1, verseCount), verseCount);
  }
  if (end === undefined || (start !== undefined && end < start)) {
    return '시작 절과 같거나 그 뒤의 끝 절을 입력하십시오.';
  }
  return verseCount === undefined ? LOADING_CHAPTER : undefined;
}

/** Tab validates the literal endpoint; lookup can clamp only its upper bound. */
export function referenceFieldsState(
  fields: ReferenceFields,
  bounds: ReferenceBounds | undefined,
) {
  const book = selectedBook(fields.book);
  const chapter = positiveNumber(fields.chapter);
  const start = positiveNumber(fields.start);
  const end = fields.end === '' ? start : positiveNumber(fields.end);
  const edition = bounds?.bookId === book?.id ? bounds : undefined;
  const counts = edition?.chapterVerses;
  const verseCount = chapter === undefined ? undefined : counts?.[chapter - 1];
  const errors: Record<ReferencePart, string | undefined> = {
    book: book ? undefined : '성경 책을 골라야 합니다.',
    chapter: chapterError(book, chapter, edition),
    start: startError(start, verseCount),
    end: endError(start, end, verseCount),
  };
  const clampedEnd =
    end !== undefined && verseCount !== undefined
      ? Math.min(end, verseCount)
      : undefined;
  const input =
    book &&
    !errors.chapter &&
    !errors.start &&
    clampedEnd !== undefined &&
    start !== undefined &&
    clampedEnd >= start
      ? `${book.korean} ${chapter}:${start}${clampedEnd === start ? '' : `-${clampedEnd}`}`
      : '';
  const enabled = {
    book: true,
    chapter: book !== undefined,
    start: book !== undefined && errors.chapter === undefined,
    end:
      book !== undefined &&
      errors.chapter === undefined &&
      (errors.start === undefined || errors.start === LOADING_CHAPTER),
  };
  return {book, errors, input, clampedEnd, enabled};
}

/** Clears descendants of invalid input, preserving values while bounds load. */
export function reconcileReferenceFields(
  fields: ReferenceFields,
  bounds?: ReferenceBounds,
): ReferenceFields {
  const book = selectedBook(fields.book);
  const chapter = positiveNumber(fields.chapter);
  const start = positiveNumber(fields.start);
  const edition = bounds?.bookId === book?.id ? bounds : undefined;
  const counts = edition?.chapterVerses;
  const count = chapter === undefined ? undefined : counts?.[chapter - 1];
  if (!book) {
    return fields.chapter || fields.start || fields.end
      ? {...fields, chapter: '', start: '', end: ''}
      : fields;
  }
  if (
    !chapter ||
    chapter > (edition?.chapterLimit ?? book.chapters) ||
    (edition?.chapterLimit === undefined && counts && !count)
  ) {
    return fields.start || fields.end
      ? {...fields, start: '', end: ''}
      : fields;
  }
  if ((!start || (count !== undefined && start > count)) && fields.end) {
    return {...fields, end: ''};
  }
  return fields;
}

/**
 * Sets one box and clears the boxes that no longer fit. Pasting `3:16-18` or
 * `16-18` fills the chapter and verse boxes at once.
 */
export function changeReferenceField(
  fields: ReferenceFields,
  {part, value}: {readonly part: ReferencePart; readonly value: string},
  bounds?: ReferenceBounds,
): ReferenceFields {
  if (part !== 'book') {
    const whole = /^(\d+)\s*:\s*(\d+)\s*[-~\uFF5E]\s*(\d+)$/u.exec(value);
    if (whole) {
      return reconcileReferenceFields(
        {
          ...fields,
          chapter: whole[1] ?? '',
          start: whole[2] ?? '',
          end: whole[3] ?? '',
        },
        bounds,
      );
    }
    const verses =
      part === 'start' ? /^(\d+)\s*[-~\uFF5E]\s*(\d+)$/u.exec(value) : null;
    if (verses) {
      return reconcileReferenceFields(
        {
          ...fields,
          start: verses[1] ?? '',
          end: verses[2] ?? '',
        },
        bounds,
      );
    }
  }
  if (part !== 'book' && !/^\d*$/u.test(value)) return fields;
  if (fields[part] === value) return fields;
  if (
    part === 'book' &&
    fields.chapter !== '' &&
    selectedBook(fields.book)?.id !== selectedBook(value)?.id
  ) {
    return {...EMPTY_REFERENCE, book: value};
  }
  return reconcileReferenceFields(
    {
      ...fields,
      [part]: value,
      ...(part === 'start' ? {end: ''} : {}),
    },
    bounds,
  );
}
