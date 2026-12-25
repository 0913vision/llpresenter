import type {BibleSearchRequest} from '@core/schema/bible/bibleSearch';
import {BibleChapterCache} from './chapterCache';
import {InTurn} from '@core/common/inTurn';
import {BOOK_SUGGESTION_LIMIT, findBibleBooks} from '@core/bible';
import type {SettingsReader} from '@core/schema/app/settingsReader';
import type {Translation} from '@core/schema/bible/bible';
import {
  BIBLE_LOOKUP_LIMITS,
  parseBibleLookupReply,
  type BibleIndex,
  type BibleIndexRequest,
  type BibleLookupReply,
  type BibleLookupRequest,
} from '@core/schema/bible/bibleLookup';
import type {Logger} from '../base/log';
import {BibleLibrary, loadBibleLibrary} from './library';

const BOOK_PREFIX = /^(요한\s*[1-3]\s*서|(?:[1-3]\s*)?[\p{L}\p{M}\s]+)(.*)$/u;
const WARNED_FILE_LIMIT = 128;

/**
 * What the Bible lookup uses: the Bible folder, the settings, the log, and the
 * optional shared chapter cache.
 */
export interface BibleLookupOptions {
  readonly folder: string;
  readonly settings: Promise<SettingsReader | null>;
  readonly log: Logger;
  readonly cache?: BibleChapterCache;
}

interface BibleCatalog {
  readonly library: BibleLibrary;
  readonly translations: readonly Translation[];
}

async function suggestions(request: BibleLookupRequest, library: BibleLibrary) {
  const [, name = '', range = ''] =
    BOOK_PREFIX.exec(request.input.trim()) ?? [];
  const candidates = [];
  for (const book of findBibleBooks(name).slice(0, BOOK_SUGGESTION_LIMIT)) {
    const input = `${book.korean} ${range.trim()}`.trim();
    if (input.length > BIBLE_LOOKUP_LIMITS.input) continue;
    const result = await library.resolve(request.translation, input);
    candidates.push({
      bookId: book.id,
      name: book.korean,
      input,
      ...(result.ok
        ? {
            resolved: {
              ref: result.value.ref,
              verseCount: result.value.verses.length,
            },
          }
        : {}),
    });
  }
  return candidates;
}

/** Primes header indexes at startup and caps serialized lookup work. */
export class BibleLookupSession {
  private library: BibleLibrary | null = null;
  private readonly cache: BibleChapterCache;
  private readonly warnedFiles = new Set<string>();
  private translationsKey: string | null = null;
  /** The startup index, then the lookups, one after another. */
  private readonly line = new InTurn();
  private waiting = 0;
  private disposed = false;
  private needsRefresh = false;

  constructor(private readonly options: BibleLookupOptions) {
    this.cache = options.cache ?? new BibleChapterCache();
    this.line
      .run(() => this.refresh())
      .then(
        () => undefined,
        (error: unknown) => {
          if (!this.disposed) {
            this.options.log.warn('could not index Bible translations', error);
          }
        },
      );
  }

  async search(request: BibleSearchRequest) {
    const {library} = await this.enqueue(() =>
      this.requireCatalog(request.translation),
    );
    return library.search(request);
  }

  lookup(request: BibleLookupRequest): Promise<BibleLookupReply> {
    return this.enqueue(() => this.resolve(request));
  }

  /** The verse counts of every book of a translation; none when it is missing. */
  async index(request: BibleIndexRequest): Promise<BibleIndex> {
    return this.enqueue(async () => {
      const {library} = await this.requireCatalog();
      return {
        translation: request.translation,
        books: library.index(request.translation),
      };
    });
  }

  async availableTranslations(): Promise<readonly Translation[]> {
    return this.enqueue(async () => {
      const {library, translations} = await this.requireCatalog();
      return translations.filter(item => library.hasTranslation(item.id));
    });
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    if (this.disposed || this.waiting >= BIBLE_LOOKUP_LIMITS.pending) {
      return Promise.reject(new Error('Bible lookup is unavailable'));
    }
    this.waiting++;
    const answer = this.line.run(run);
    const done = (): void => {
      this.waiting--;
    };
    void answer.then(done, done);
    return answer;
  }

  dispose(): void {
    this.disposed = true;
    this.library?.clear();
    this.library = null;
    this.warnedFiles.clear();
  }

  private ensureOpen(): void {
    if (this.disposed) throw new Error('Bible lookup was closed');
  }

  /**
   * Notes a translation file the last load skipped, so the next lookup reads
   * it again; true the first time it is skipped, when it is written down.
   */
  private skippedFirst(file: string): boolean {
    this.needsRefresh = true;
    if (this.disposed || this.warnedFiles.has(file)) return false;
    if (this.warnedFiles.size >= WARNED_FILE_LIMIT) {
      const oldest = this.warnedFiles.values().next().value;
      if (oldest !== undefined) this.warnedFiles.delete(oldest);
    }
    this.warnedFiles.add(file);
    return true;
  }

  private async requireCatalog(
    searchTranslation?: string,
  ): Promise<BibleCatalog> {
    const catalog = await this.refresh(searchTranslation);
    if (!catalog) throw new Error('Bible settings are unavailable');
    return catalog;
  }

  private async refresh(
    searchTranslation?: string,
  ): Promise<BibleCatalog | null> {
    this.ensureOpen();
    const settings = await this.options.settings;
    this.ensureOpen();
    const document = settings?.get('bible');
    if (document?.name !== 'bible') {
      return null;
    }
    const {translations} = document.value;
    const key = JSON.stringify(translations.map(({id, file}) => ({id, file})));
    let library = this.library;
    // NOTE(0913vision): A missing file for another edition must not evict
    // the selected edition between keystrokes. Ordinary lookups still retry.
    const retry =
      this.needsRefresh &&
      (searchTranslation === undefined ||
        !library?.hasTranslation(searchTranslation));
    if (!library || key !== this.translationsKey || retry) {
      this.needsRefresh = false;
      const loaded = await loadBibleLibrary({
        folder: this.options.folder,
        cache: this.cache,
        translations,
        onProblem: problem => {
          if (this.skippedFirst(problem.file)) {
            this.options.log.warn('skipped a Bible translation', problem);
          }
        },
        onMissing: file => {
          if (this.skippedFirst(file)) {
            this.options.log.info(
              'a Bible translation file is not in the Bible folder',
              {file},
            );
          }
        },
      });
      if (this.disposed) {
        loaded.clear();
        this.ensureOpen();
      }
      this.library?.clear();
      this.library = loaded;
      this.translationsKey = key;
      library = loaded;
    }
    return {library, translations};
  }

  private async resolve(
    request: BibleLookupRequest,
  ): Promise<BibleLookupReply> {
    const {library} = await this.requireCatalog();
    const [, name = ''] = BOOK_PREFIX.exec(request.input.trim()) ?? [];
    const result = await library.resolve(request.translation, request.input);
    const candidates = await suggestions(request, library);
    const bounds = library.bounds(request.translation, name);
    const chapterBounds = library.chapterBounds(
      request.translation,
      request.input,
    );
    this.ensureOpen();
    const reply = parseBibleLookupReply(request, {
      ...request,
      effectiveTranslation: request.translation,
      suggestions: candidates,
      ...(bounds === undefined ? {} : {bounds}),
      ...(chapterBounds === undefined ? {} : {chapterBounds}),
      result,
    });
    if (!reply.ok) {
      throw new Error(`Invalid Bible lookup reply: ${reply.error.message}`);
    }
    return reply.value;
  }
}
