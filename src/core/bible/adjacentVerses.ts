import {exactBibleBook} from './bibleMatching';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import type {ReferenceBounds} from './referenceFields';

/** Which neighbor of a passage endpoint to move to. */
export type VerseDirection = 'previous' | 'next';

/**
 * The book a lookup passage belongs to, or undefined when its ref does not
 * start with a known book name.
 */
export function passageBook(passage: Pick<BibleLookupPassage, 'ref'>) {
  return exactBibleBook(passage.ref.split(' ')[0] ?? '');
}

/** Extends one endpoint using the translation's counts. */
export function adjacentVerseRange(
  passage: Pick<BibleLookupPassage, 'ref'> &
    Partial<Pick<BibleLookupPassage, 'verses'>>,
  bounds: ReferenceBounds | undefined,
  {
    direction,
    scope = 'book',
  }: {
    readonly direction: VerseDirection;
    readonly scope?: 'book' | 'chapter' | undefined;
  },
): string | null {
  const book = passageBook(passage);
  const range = /^.+ (\d+)(?::(\d+)(?:[-~\uFF5E](?:(\d+):)?(\d+))?)?$/u.exec(
    passage.ref,
  );
  if (!book || !range || bounds?.bookId !== book.id) return null;
  const counts = bounds.chapterVerses;
  let start = {chapter: Number(range[1]), verse: Number(range[2] ?? 1)};
  let end = {chapter: Number(range[3] ?? range[1]), verse: 0};
  const first = passage.verses?.[0];
  const last = passage.verses?.at(-1);
  end.verse = Number(
    range[4] ?? range[2] ?? counts[end.chapter - 1] ?? last?.verse,
  );
  if (first?.endVerse !== undefined && first.chapter === start.chapter) {
    start.verse = Math.min(start.verse, first.verse);
  }
  if (last?.endVerse !== undefined && last.chapter === end.chapter) {
    end.verse = Math.max(end.verse, last.endVerse);
  }
  if (direction === 'previous') {
    if (start.verse > 1) start.verse--;
    else {
      const count = counts[start.chapter - 2];
      if (scope === 'chapter' || count === undefined) return null;
      start = {chapter: start.chapter - 1, verse: count};
    }
  } else if (end.verse < (counts[end.chapter - 1] ?? 0)) {
    end.verse++;
  } else {
    if (scope === 'chapter' || end.chapter >= counts.length) return null;
    end = {chapter: end.chapter + 1, verse: 1};
  }
  const ending = start.chapter === end.chapter ? '' : `${end.chapter}:`;
  return `${book.korean} ${start.chapter}:${start.verse}-${ending}${end.verse}`;
}
