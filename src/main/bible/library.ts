import type {NumberedBibleChapter} from '@core/schema/bible/numberedBibleChapter';
import {
  BIBLE_BOOKS,
  indexVerse,
  findVerses,
  verseQuery,
  type IndexedVerse,
  exactBibleBook,
  matchBooks,
  parseReference,
  resolvePassage,
  type ReferenceProblem,
  type ResolvedPassage,
} from '@core/bible';
import type {
  BibleSearchReply,
  BibleSearchRequest,
} from '@core/schema/bible/bibleSearch';
import {BIBLE_LOOKUP_LIMITS} from '@core/schema/bible/bibleLookup';
import type {Result} from '@core/common/result';
import {
  loadBibleChapterLibrary,
  type BibleChapterLibrary,
  type BibleChapterLibraryOptions,
} from './chapterLibrary';

/** Resolves passages from an indexed catalog without loading whole files. */
export class BibleLibrary {
  constructor(private readonly catalog: BibleChapterLibrary) {}

  get translations() {
    return this.catalog.translations;
  }

  hasTranslation(translation: string): boolean {
    return this.catalog.header(translation) !== undefined;
  }

  /** The verse counts of every book of an edition, from its file index. */
  index(translation: string) {
    return (this.catalog.header(translation)?.books ?? [])
      .filter(entry => entry.chapters.length > 0)
      .map(entry => ({
        bookId: entry.id,
        chapterVerses: entry.chapters.map(chapter => chapter.verses),
      }));
  }

  /** Verse counts for the selected edition, read from its file index. */
  bounds(translation: string, name: string) {
    const matches = matchBooks(name);
    const book =
      exactBibleBook(name) ?? (matches.length === 1 ? matches[0] : undefined);
    const entry = this.catalog
      .header(translation)
      ?.books.find(entry => entry.id === book?.id);
    return (
      entry && {
        bookId: entry.id,
        chapterVerses: entry.chapters.map(chapter => chapter.verses),
      }
    );
  }

  chapterBounds(translation: string, input: string) {
    const parsed = parseReference(input);
    if (!parsed.ok) return undefined;
    const {book, chapter} = parsed.value;
    const entry = this.catalog
      .header(translation)
      ?.books.find(entry => entry.id === book.id)?.chapters[chapter - 1];
    return entry && {bookId: book.id, chapter, verses: entry.verses};
  }

  async resolve(
    translation: string,
    input: string,
  ): Promise<
    Result<
      ResolvedPassage & {readonly translationLabel: string},
      ReferenceProblem
    >
  > {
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
          this.catalog.chapter(translation, book, chapter),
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

  private searchVersion = 0;
  private reading:
    | {
        translation: string;
        index: Promise<IndexedVerse[]>;
        controller: AbortController;
      }
    | undefined;

  async search(request: BibleSearchRequest): Promise<BibleSearchReply> {
    const {translation, input, limit} = request;
    const empty = {translation, input, count: 0, hits: []};
    const version = ++this.searchVersion;
    if (this.reading?.translation !== translation) {
      this.reading?.controller.abort();
      this.reading = undefined;
    }
    if (!this.hasTranslation(translation)) return empty;
    const {words, reference} = verseQuery(input);
    if (reference) {
      const result = await this.resolve(translation, reference);
      if (version !== this.searchVersion || !result.ok) return empty;
      return {
        ...empty,
        count: 1,
        hits: [
          {ref: result.value.ref, text: result.value.verses[0]?.text ?? ''},
        ],
      };
    }
    if (!words.length && !request.warm) return empty;
    // NOTE(0913vision): Typing shares the first read. Only the latest query scans the finished index.
    if (!this.reading) {
      const controller = new AbortController();
      this.reading = {
        translation,
        controller,
        index: this.readVerses(translation, controller.signal),
      };
    }
    const index = await this.reading.index;
    if (version !== this.searchVersion || !words.length) return empty;
    return {translation, input, ...findVerses(index, words, limit)};
  }

  private async readVerses(translation: string, signal: AbortSignal) {
    const index: IndexedVerse[] = [];
    const books = this.index(translation).sort((a, b) => a.bookId - b.bookId);
    for (const {bookId, chapterVerses} of books) {
      const book = BIBLE_BOOKS.find(entry => entry.id === bookId);
      if (!book) continue;
      for (let chapter = 1; chapter <= chapterVerses.length; chapter++) {
        const lines = await this.catalog.chapter(translation, bookId, chapter);
        if (!lines || signal.aborted) return [];
        appendChapter(index, `${book.korean} ${chapter}`, lines);
      }
    }
    return index;
  }

  clear(): void {
    this.searchVersion++;
    this.reading?.controller.abort();
    this.reading = undefined;
    this.catalog.clear();
  }
}

/** Loads only installed headers; chapter reads happen during valid lookups. */
export async function loadBibleLibrary(
  options: BibleChapterLibraryOptions,
): Promise<BibleLibrary> {
  return new BibleLibrary(await loadBibleChapterLibrary(options));
}

function appendChapter(
  index: IndexedVerse[],
  chapterRef: string,
  lines: NumberedBibleChapter,
): void {
  for (const [offset, slot] of lines.entries()) {
    if (slot === '') continue;
    index.push(
      indexVerse(
        `${chapterRef}:${offset + 1}`,
        typeof slot === 'string' ? slot : slot.text,
      ),
    );
  }
}
