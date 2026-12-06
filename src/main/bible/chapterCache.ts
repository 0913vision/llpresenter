import type {LiveBibleChapter} from '@core/schema/bible/liveBibleChapter';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {liveBibleOf} from '@core/bible';

/**
 * The most installed chapters the cache keeps. The one read longest ago goes
 * first; live chapters are not counted.
 */
export const BIBLE_CHAPTER_CACHE_LIMIT = 32;
/**
 * The most bytes of installed chapter text the cache keeps (8 MiB), counted by
 * the `bytes` of each entry.
 */
export const BIBLE_CHAPTER_CACHE_MAX_BYTES = 8_388_608;

/**
 * The verse texts of one chapter of a translation, with the bytes they count
 * against the cache budget.
 */
export interface CachedBibleChapter {
  readonly translation: string;
  readonly book: number;
  readonly chapter: number;
  readonly bytes: number;
  readonly verses: LiveBibleChapter;
}

function cacheKey(translation: string, book: number, chapter: number): string {
  return JSON.stringify([translation, book, chapter]);
}

/** Installed chapters share an LRU budget; live chapters remain for the session. */
export class BibleChapterCache {
  private readonly entries = new Map<string, CachedBibleChapter>();
  private bytes = 0;

  /** Refreshes recency on a hit. Only validated chapter text belongs here. */
  read(
    translation: string,
    book: number,
    chapter: number,
  ): LiveBibleChapter | undefined {
    const key = cacheKey(translation, book, chapter);
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.verses;
  }

  store(entry: CachedBibleChapter): void {
    const key = cacheKey(entry.translation, entry.book, entry.chapter);
    this.remove(key);
    this.entries.set(key, entry);
    if (entry.translation !== LIVE_BIBLE_ID) this.bytes += entry.bytes;
    while (
      [...this.entries.values()].filter(
        item => item.translation !== LIVE_BIBLE_ID,
      ).length > BIBLE_CHAPTER_CACHE_LIMIT ||
      this.bytes > BIBLE_CHAPTER_CACHE_MAX_BYTES
    ) {
      const oldest = [...this.entries].find(
        ([, item]) => item.translation !== LIVE_BIBLE_ID,
      )?.[0];
      if (oldest === undefined) break;
      this.remove(oldest);
    }
  }

  removeTranslation(translation: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.translation === translation) this.remove(key);
    }
  }

  clearFiles(): void {
    for (const [key, entry] of this.entries) {
      if (!liveBibleOf(entry.translation)) this.remove(key);
    }
  }

  clear(): void {
    this.entries.clear();
    this.bytes = 0;
  }

  private remove(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    if (entry.translation !== LIVE_BIBLE_ID) this.bytes -= entry.bytes;
    this.entries.delete(key);
  }
}
