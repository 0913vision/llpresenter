import {
  exactBibleBook,
  matchBooks,
  parseReference,
  resolvePassage,
  type ReferenceProblem,
  type ResolvedPassage,
} from '@core/bible';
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

  clear(): void {
    this.catalog.clear();
  }
}

/** Loads only installed headers; chapter reads happen during valid lookups. */
export async function loadBibleLibrary(
  options: BibleChapterLibraryOptions,
): Promise<BibleLibrary> {
  return new BibleLibrary(await loadBibleChapterLibrary(options));
}
