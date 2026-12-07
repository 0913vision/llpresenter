import {displayPassageReference} from './displayReference';
import type {Result} from '@core/common/result';
import {BIBLE_LOOKUP_LIMITS} from '@core/schema/bible/bibleLookup';
import type {BibleChunkHeader} from '@core/schema/bible/bibleChunks';
import type {NumberedBibleChapter} from '@core/schema/bible/numberedBibleChapter';
import type {TranslationId} from '@core/schema/common/ids';
import type {BibleBook} from './bibleBooks';
import {matchBooks} from './bibleMatching';

/** Why a typed reference could not be read. */
export type ReferenceErrorCode =
  | 'syntax'
  | 'unknownBook'
  | 'ambiguousBook'
  | 'missingBook'
  | 'chapter'
  | 'verse'
  | 'reversed'
  | 'omitted'
  | 'translation';

/**
 * A reference that could not be read, with a message and, for an unclear book,
 * the books it might mean.
 */
export interface ReferenceProblem {
  readonly code: ReferenceErrorCode;
  readonly message: string;
  readonly suggestions?: readonly BibleBook[];
}

/** Why a reference names nothing a translation has, by problem. */
export const PASSAGE_REASONS = {
  missingBook: '이 역본에 없는 책입니다.',
  chapter: '이 역본에 없는 장입니다.',
  verse: '이 역본에 없는 절입니다.',
  reversed: '끝 절을 시작 절과 같거나 그 뒤로 지정하십시오.',
} as const;

/**
 * A typed reference read into its parts; a null verse means the whole chapter.
 */
export interface ParsedReference {
  readonly book: BibleBook;
  readonly chapter: number;
  readonly verse: number | null;
  readonly endChapter: number;
  readonly endVerse: number | null;
}

/** One verse of a resolved passage. */
export interface PassageVerse {
  readonly chapter: number;
  readonly verse: number;
  readonly endVerse?: number;
  readonly text: string;
}

/** A reference with its verse text read from one translation. */
export interface ResolvedPassage {
  readonly translation: TranslationId;
  readonly ref: string;
  readonly displayRef: string;
  readonly book: BibleBook;
  readonly verses: readonly PassageVerse[];
}

/**
 * A translation file that gives the verse lines of one chapter, or null when
 * the chapter is missing.
 */
export interface BiblePassageSource extends Pick<
  BibleChunkHeader,
  'id' | 'language' | 'books'
> {
  readChapter(
    book: number,
    chapter: number,
  ): Promise<NumberedBibleChapter | null>;
}

const COLON =
  /^(.+?)\s*(\d+)(?:\s*:\s*(\d+)(?:\s*[-~\uFF5E]\s*(?:(\d+)\s*:\s*)?(\d+))?)?$/u;
const SPACE_VERSES =
  /^(요한\s*[1-3]\s*서|(?:[1-3]\s*)?[\p{L}\p{M}]+(?:\s+[\p{L}\p{M}]+)*)\s*(\d+)\s+(\d+)(?:\s+(\d+))?$/u;
const KOREAN_CHAPTER = /^(.+?)\s*(\d+)\s*[장편]$/u;
const KOREAN_VERSES =
  /^(.+?)\s*(\d+)\s*[장편]\s*(\d+)(?:\s*[-~\uFF5E]\s*(\d+))?\s*절$/u;
const KOREAN_CROSS =
  /^(.+?)\s*(\d+)\s*장\s*(\d+)\s*절\s*[-~\uFF5E]\s*(\d+)\s*장\s*(\d+)\s*절$/u;
const BOOK_NAME = /^(?:요한\s*[1-3]\s*서|(?:[1-3]\s*)?[\p{L}\p{M}\s]+)$/u;

function error(
  code: ReferenceErrorCode,
  message: string,
): Result<never, ReferenceProblem> {
  return {ok: false, error: {code, message}};
}

function referenceParts(
  input: string,
): ReadonlyArray<string | undefined> | null {
  const text = input.trim();
  const colon = COLON.exec(text);
  if (colon && BOOK_NAME.test((colon[1] ?? '').trim())) return colon.slice(1);
  const spaced = SPACE_VERSES.exec(text);
  if (spaced) return [spaced[1], spaced[2], spaced[3], undefined, spaced[4]];
  const cross = KOREAN_CROSS.exec(text);
  if (cross) return cross.slice(1);
  const verses = KOREAN_VERSES.exec(text);
  if (verses) return [verses[1], verses[2], verses[3], undefined, verses[4]];
  const chapter = KOREAN_CHAPTER.exec(text);
  return chapter ? [chapter[1], chapter[2]] : null;
}

/** Parses either colon or Korean chapter/verse syntax without mixing them. */
export function parseReference(
  input: string,
): Result<ParsedReference, ReferenceProblem> {
  const parts = referenceParts(input);
  const [name = '', chapterText, verseText, endChapterText, endVerseText] =
    parts ?? [];
  if (!parts || !BOOK_NAME.test(name.trim())) {
    return error('syntax', '성경 구절을 찾지 못했습니다. 구절을 확인하십시오.');
  }
  const chapter = Number(chapterText);
  const verse = verseText === undefined ? null : Number(verseText);
  const endChapter =
    endChapterText === undefined ? chapter : Number(endChapterText);
  const endVerse = endVerseText === undefined ? verse : Number(endVerseText);
  if (
    ![chapter, verse, endChapter, endVerse].every(
      number => number === null || (Number.isSafeInteger(number) && number > 0),
    )
  ) {
    return error(
      'syntax',
      '성경 구절을 찾지 못했습니다. 구절 주소 형식을 확인하십시오.',
    );
  }
  const matches = matchBooks(name);
  const book = matches[0];
  if (book === undefined) {
    return error(
      'unknownBook',
      '성경 책을 찾지 못했습니다. 책 이름을 확인하십시오.',
    );
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: {
        code: 'ambiguousBook',
        message: '목록에서 성경 책을 선택하십시오.',
        suggestions: matches,
      },
    };
  }
  if (/\d\s*편/u.test(input) && book.id !== 19) {
    return error(
      'syntax',
      '시편에서만 편을 사용할 수 있습니다. 장으로 입력하십시오.',
    );
  }
  return {ok: true, value: {book, chapter, verse, endChapter, endVerse}};
}

function rangeText(reference: ParsedReference, endVerse: number): string {
  const {chapter, verse, endChapter} = reference;
  if (verse === null) return String(chapter);
  const start = `${chapter}:${verse}`;
  if (endChapter !== chapter) return `${start}-${endChapter}:${endVerse}`;
  return endVerse === verse ? start : `${start}-${endVerse}`;
}

interface PlannedChapter {
  readonly chapter: number;
  readonly start: number;
  readonly end: number;
}

interface PassagePlan {
  readonly reference: ParsedReference;
  readonly endVerse: number;
  readonly chapters: readonly PlannedChapter[];
}

function planPassage(
  translation: BiblePassageSource,
  input: string,
): Result<PassagePlan, ReferenceProblem> {
  const parsed = parseReference(input);
  if (!parsed.ok) return parsed;
  const reference = parsed.value;
  const {book, chapter, verse, endChapter} = reference;
  const content = translation.books.find(candidate => candidate.id === book.id);
  if (!content) return error('missingBook', PASSAGE_REASONS.missingBook);
  const first = content.chapters[chapter - 1];
  const last = content.chapters[endChapter - 1];
  if (!first || !last) return error('chapter', PASSAGE_REASONS.chapter);
  const startVerse = verse ?? 1;
  const endVerse = reference.endVerse ?? last.verses;
  if (startVerse > first.verses || endVerse > last.verses) {
    return error('verse', PASSAGE_REASONS.verse);
  }
  if (
    endChapter < chapter ||
    (endChapter === chapter && endVerse < startVerse)
  ) {
    return error('reversed', PASSAGE_REASONS.reversed);
  }
  let count = 0;
  const chapters: PlannedChapter[] = [];
  for (let current = chapter; current <= endChapter; current++) {
    const start = current === chapter ? startVerse : 1;
    const end =
      current === endChapter
        ? endVerse
        : (content.chapters[current - 1]?.verses ?? 0);
    count += end - start + 1;
    if (count > BIBLE_LOOKUP_LIMITS.verses) {
      return error(
        'verse',
        '한 번에 불러올 수 있는 절 수를 넘었습니다. 범위를 줄이십시오.',
      );
    }
    chapters.push({chapter: current, start, end});
  }
  return {ok: true, value: {reference, endVerse, chapters}};
}

/** Validates the requested range before reading only its needed chapters. */
export async function resolvePassage(
  translation: BiblePassageSource,
  input: string,
): Promise<Result<ResolvedPassage, ReferenceProblem>> {
  const planned = planPassage(translation, input);
  if (!planned.ok) return planned;
  const {reference, endVerse, chapters} = planned.value;
  const {book} = reference;
  const verses: PassageVerse[] = [];
  for (const {chapter: current, start, end} of chapters) {
    const lines = await translation.readChapter(book.id, current);
    if (lines === null) {
      return error(
        'translation',
        '이 역본을 불러오지 못했습니다. 다른 역본을 선택하십시오.',
      );
    }
    for (const [index, slot] of lines.entries()) {
      const verse = index + 1;
      if (verse > end) break;
      const endVerse = typeof slot === 'string' ? verse : slot.endVerse;
      if (slot === '' || endVerse < start) continue;
      verses.push(
        typeof slot === 'string'
          ? {chapter: current, verse, text: slot}
          : {chapter: current, verse, text: slot.text, endVerse},
      );
    }
  }
  if (verses.length === 0) {
    return error(
      'omitted',
      '이 역본에는 해당 절이 없습니다. 다른 역본이나 절을 선택하십시오.',
    );
  }
  const range = rangeText(reference, endVerse);
  const name =
    translation.language.toLowerCase().split('-')[0] === 'ko'
      ? book.korean
      : book.english;
  return {
    ok: true,
    value: {
      translation: translation.id,
      ref: `${book.korean} ${range}`,
      displayRef: displayPassageReference(
        `${name} ${range}`,
        verses[0],
        verses.at(-1),
      ),
      book,
      verses,
    },
  };
}
