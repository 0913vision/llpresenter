import type {NumberedBibleChapter} from '@core/schema/bible/numberedBibleChapter';
import {basename, extname, join} from 'node:path';
import type {Translation} from '@core/schema/bible/bible';
import type {FileError} from '@core/schema/common/fileFormat';
import {BibleChapterCache} from './chapterCache';
import {
  readBibleChapter,
  readBibleChapterFile,
  type BibleChapterFile,
} from './chapterFile';
import {isMissingFile} from '../base/files/fsErrors';

/**
 * What the chapter library reads: the Bible folder, the installed translations,
 * the optional shared chapter cache, and where file problems go.
 */
export interface BibleChapterLibraryOptions {
  readonly folder: string;
  readonly cache?: BibleChapterCache;
  readonly translations: readonly Translation[];
  readonly onProblem: (problem: FileError) => void;
  /**
   * A translation of the settings whose file is not in the Bible folder, as
   * the ones the settings start with until they are put there; a broken file
   * goes to `onProblem`. Without it, a missing file goes to `onProblem` too.
   */
  readonly onMissing?: ((file: string) => void) | undefined;
}

function fileProblem(file: string, error: unknown): FileError {
  return {
    kind: 'read',
    file,
    field: '',
    message: error instanceof Error ? error.message : String(error),
  };
}

/** Owns translation indexes and the in-memory chapter cache. */
export class BibleChapterLibrary {
  private readonly files = new Map<string, BibleChapterFile>();
  private closed = false;
  private readonly cache: BibleChapterCache;
  constructor(
    files: readonly BibleChapterFile[],
    private readonly onProblem: (problem: FileError) => void,
    cache = new BibleChapterCache(),
  ) {
    this.cache = cache;
    for (const file of files) this.files.set(file.header.id, file);
  }

  get translations() {
    return [...this.files.values()].map(file => file.header);
  }

  header(translation: string) {
    return this.files.get(translation)?.header;
  }

  async chapter(
    translation: string,
    book: number,
    chapter: number,
  ): Promise<NumberedBibleChapter | null> {
    const indexed = this.files.get(translation);
    const entry = indexed?.header.books
      .find(candidate => candidate.id === book)
      ?.chapters.at(chapter - 1);
    if (!indexed || !entry || !Number.isSafeInteger(chapter) || chapter < 1) {
      return null;
    }
    const cached = this.cache.read(translation, book, chapter);
    if (cached) return cached;
    try {
      const verses = await readBibleChapter(indexed, book, chapter);
      if (this.closed || this.files.get(translation) !== indexed) return null;
      this.cache.store({
        translation,
        book,
        chapter,
        bytes: entry.bytes,
        verses,
      });
      return verses;
    } catch (error: unknown) {
      if (!this.closed && this.files.get(translation) === indexed) {
        this.files.delete(translation);
        this.cache.removeTranslation(translation);
        this.onProblem(fileProblem(indexed.file, error));
      }
      return null;
    }
  }

  clear(): void {
    this.closed = true;
    this.files.clear();
    this.cache.clear();
  }
}

/** Loads only installed headers and reports each broken file once per load. */
export async function loadBibleChapterLibrary({
  folder,
  cache,
  translations,
  onProblem,
  onMissing,
}: BibleChapterLibraryOptions): Promise<BibleChapterLibrary> {
  const files: BibleChapterFile[] = [];
  const ids = new Set<string>();
  const warned = new Set<string>();
  const report = (problem: FileError) => {
    if (warned.has(problem.file)) return;
    warned.add(problem.file);
    onProblem(problem);
  };
  for (const installed of translations) {
    const file = join(folder, installed.file);
    try {
      if (ids.has(installed.id)) {
        throw new Error('Duplicate installed translation id');
      }
      ids.add(installed.id);
      if (
        basename(installed.file) !== installed.file ||
        /[\\/:]/u.test(installed.file) ||
        extname(installed.file).toLowerCase() !== '.llbible'
      ) {
        throw new Error('Expected a bare .llbible file name');
      }
      files.push(await readBibleChapterFile(file, installed.id));
    } catch (error: unknown) {
      if (onMissing !== undefined && isMissingFile(error)) onMissing(file);
      else report(fileProblem(file, error));
    }
  }
  return new BibleChapterLibrary(files, report, cache);
}
