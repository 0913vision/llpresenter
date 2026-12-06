import {
  BIBLE_BOOKS,
  BIBLE_VERSE_COUNTS,
  PASSAGE_REASONS,
  parseReference,
  resolvePassage,
  type ReferenceProblem,
  type ResolvedPassage,
  type ParsedReference,
  exactBibleBook,
  matchBooks,
  liveBibleOf,
  liveChapterCount,
} from '@core/bible';
import {BIBLE_LOOKUP_LIMITS} from '@core/schema/bible/bibleLookup';
import type {Result} from '@core/common/result';
import {
  loadBibleChapterLibrary,
  type BibleChapterLibrary,
  type BibleChapterLibraryOptions,
} from './chapterLibrary';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {
  isMovedVerse,
  numberedBibleVerses,
  type LiveBibleChapter,
  type NumberedBibleChapter,
} from '@core/schema/bible/liveBibleChapter';

interface VerseMove {
  readonly chapter: number;
  readonly verses: readonly number[];
  readonly page: number;
}

const COG_VERSE_MOVES: Readonly<Record<number, VerseMove>> = {
  13: {chapter: 9, verses: [33], page: 6},
  20: {chapter: 6, verses: [22], page: 5},
  23: {chapter: 41, verses: [6, 7], page: 40},
  28: {chapter: 13, verses: [14], page: 14},
};

function requestedVerse(
  reference: ParsedReference,
  chapter: number,
  verse: number,
): boolean {
  return (
    (chapter > reference.chapter || verse >= (reference.verse ?? 1)) &&
    (chapter < reference.endChapter ||
      reference.endVerse === null ||
      verse <= reference.endVerse)
  );
}

/** Resolves passages from an indexed catalog without loading whole files. */
export class BibleLibrary {
  constructor(private readonly catalog: BibleChapterLibrary) {}

  get translations() {
    return this.catalog.translations;
  }

  complete(translation: string): boolean {
    if (liveBibleOf(translation)) return true;
    const header = this.catalog.header(translation);
    return (
      header !== undefined &&
      BIBLE_BOOKS.every(book =>
        header.books.some(
          entry =>
            entry.id === book.id && entry.chapters.length === book.chapters,
        ),
      )
    );
  }

  hasTranslation(translation: string): boolean {
    return (
      liveBibleOf(translation) !== undefined ||
      this.catalog.header(translation) !== undefined
    );
  }

  hasBook(translation: string, book: number): boolean {
    return (
      liveBibleOf(translation) !== undefined ||
      this.catalog
        .header(translation)
        ?.books.some(entry => entry.id === book) === true
    );
  }

  /** Returns the existing canonical bounds for the legacy reference form. */
  bounds(translation: string, name: string) {
    if (translation !== LIVE_BIBLE_ID && liveBibleOf(translation)) {
      return undefined;
    }
    const matches = matchBooks(name);
    const book =
      exactBibleBook(name) ?? (matches.length === 1 ? matches[0] : undefined);
    const chapterVerses =
      book === undefined ? undefined : BIBLE_VERSE_COUNTS[book.id - 1];
    return book && chapterVerses ? {bookId: book.id, chapterVerses} : undefined;
  }

  /** Reports the printed final verse of a chapter read during this lookup. */
  chapterBounds(translation: string, input: string) {
    if (translation === LIVE_BIBLE_ID || !liveBibleOf(translation)) {
      return undefined;
    }
    const parsed = parseReference(input);
    if (!parsed.ok) return undefined;
    const {book, chapter} = parsed.value;
    const verses = this.catalog.cachedChapter(translation, book.id, chapter);
    return verses
      ? {bookId: book.id, chapter, verses: numberedBibleVerses(verses).length}
      : undefined;
  }

  private async readLivePassage(
    reference: ParsedReference,
    readPage: (chapter: number) => Promise<LiveBibleChapter | null>,
    move: VerseMove | undefined,
  ): Promise<Map<number, NumberedBibleChapter> | null> {
    const contents = new Map<number, NumberedBibleChapter>();
    let sourcePage: LiveBibleChapter | undefined;
    for (
      let current = reference.chapter;
      current <= reference.endChapter;
      current++
    ) {
      const page = await readPage(current);
      if (!page) return null;
      if (current === move?.page) sourcePage = page;
      contents.set(current, numberedBibleVerses(page));
    }
    if (!move) return contents;

    const target = contents.get(move.chapter);
    if (!target) return contents;
    const missing = move.verses.filter(
      verse =>
        requestedVerse(reference, move.chapter, verse) &&
        target[verse - 1] === '',
    );
    if (missing.length === 0) return contents;

    const source = sourcePage ?? (await readPage(move.page));
    if (!source) return null;
    const movedVerses = source.filter(isMovedVerse);
    const moved = target.slice();
    for (const verse of missing) {
      const label = `${move.chapter}:${verse}`;
      const slot = movedVerses.find(slot => slot.label === label);
      if (slot) moved[verse - 1] = slot.text;
    }
    contents.set(move.chapter, moved);
    return contents;
  }

  async resolve(
    translation: string,
    input: string,
    cacheOnly = false,
  ): Promise<
    Result<
      ResolvedPassage & {readonly translationLabel: string},
      ReferenceProblem
    >
  > {
    const live = liveBibleOf(translation);
    if (live) {
      const parsed = parseReference(input);
      if (!parsed.ok) return parsed;
      const {book, chapter, endChapter} = parsed.value;
      const chapterCount = liveChapterCount(translation, book.id) ?? 0;
      if (chapter > chapterCount || endChapter > chapterCount) {
        return {
          ok: false,
          error: {code: 'chapter', message: PASSAGE_REASONS.chapter},
        };
      }
      if (endChapter < chapter) {
        return {
          ok: false,
          error: {code: 'reversed', message: PASSAGE_REASONS.reversed},
        };
      }
      const contents = await this.readLivePassage(
        parsed.value,
        current =>
          cacheOnly
            ? this.catalog.cachedLiveChapter(book.id, current, translation)
            : this.catalog.chapter(translation, book.id, current),
        live.code === 'COG' ? COG_VERSE_MOVES[book.id] : undefined,
      );
      if (!contents) {
        return {
          ok: false,
          error: {
            code: 'translation',
            message: '성경 본문을 받지 못했습니다. 인터넷 연결을 확인하십시오.',
          },
        };
      }
      const chapters = [];
      for (const [current, verses] of contents) {
        chapters[current - 1] = {offset: 0, bytes: 1, verses: verses.length};
      }
      const result = await resolvePassage(
        {
          id: live.translation.id,
          language: 'ko',
          books: [{id: book.id, chapters}],
          readChapter: (_id, current) =>
            Promise.resolve(contents.get(current) ?? null),
        },
        input,
      );
      return result.ok
        ? {ok: true, value: {...result.value, translationLabel: live.name}}
        : result;
    }
    const header = this.catalog.header(translation);
    if (!header) {
      return {
        ok: false,
        error: {
          code: 'translation',
          message: '이 역본을 불러오지 못했습니다. 다른 역본을 선택하십시오.',
        },
      };
    }
    const result = await resolvePassage(
      {
        ...header,
        readChapter: (book, chapter) =>
          this.catalog
            .chapter(translation, book, chapter)
            .then(lines => lines && numberedBibleVerses(lines)),
      },
      input,
    );
    return result.ok
      ? {
          ok: true,
          value: {
            ...result.value,
            translationLabel: header.shortName.slice(
              0,
              BIBLE_LOOKUP_LIMITS.input,
            ),
          },
        }
      : result;
  }

  clear(preserveLive = false): void {
    this.catalog.clear(preserveLive);
  }
}

/** Loads only installed headers; chapter reads happen during valid lookups. */
export async function loadBibleLibrary(
  options: BibleChapterLibraryOptions,
): Promise<BibleLibrary> {
  return new BibleLibrary(await loadBibleChapterLibrary(options));
}
