import {useEffect, useState} from 'react';
import type {BibleLookupApi} from '@contracts/ipc/bible';
import type {TranslationId} from '@core/schema/common/ids';
import {logFailure} from '@renderer/platform/logFailure';

/** The verse count of each chapter, by book id, for one translation. */
export type BibleIndexBooks = ReadonlyMap<number, readonly number[]>;

type ReadIndex = NonNullable<BibleLookupApi['getIndex']>;

interface IndexEntry {
  books: BibleIndexBooks | null;
  readonly ready: Promise<unknown>;
}

// NOTE(0913vision): The counts are small and fixed for a translation, so each
// window reads them once and keeps them; checking a typed book or chapter
// then needs no lookup and no wait.
const indexes = new WeakMap<ReadIndex, Map<TranslationId, IndexEntry>>();

function keptIndex(
  read: ReadIndex,
  translation: TranslationId,
): IndexEntry | undefined {
  return indexes.get(read)?.get(translation);
}

function readIndex(read: ReadIndex, translation: TranslationId): IndexEntry {
  const known = keptIndex(read, translation);
  if (known !== undefined) return known;
  const entries = indexes.get(read) ?? new Map<TranslationId, IndexEntry>();
  indexes.set(read, entries);
  const entry: IndexEntry = {
    books: null,
    ready: read({translation}).then(
      index => {
        entry.books = new Map(
          index.books.map(book => [book.bookId, book.chapterVerses]),
        );
      },
      (error: unknown) => {
        entries.delete(translation);
        logFailure(window.llp, 'Could not read the Bible verse counts', error);
      },
    ),
  };
  entries.set(translation, entry);
  return entry;
}

/**
 * The kept verse counts of a translation: null until they are read the first
 * time, or when this window cannot read them.
 */
export function useBibleIndex(
  api: BibleLookupApi,
  translation: TranslationId | undefined,
): BibleIndexBooks | null {
  const read = api.getIndex;
  const [, setRead] = useState(0);
  useEffect(() => {
    if (read === undefined || translation === undefined) return undefined;
    const entry = readIndex(read, translation);
    if (entry.books !== null) return undefined;
    let active = true;
    entry.ready.then(
      () => {
        if (active) setRead(count => count + 1);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [read, translation]);
  if (read === undefined || translation === undefined) return null;
  return keptIndex(read, translation)?.books ?? null;
}
