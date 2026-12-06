import type {LlpApi} from '@contracts/ipc/api';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {
  adjacentVerseRange,
  liveBibleOf,
  liveChapterCount,
  parseReference,
  passageBook,
  type ReferenceBounds,
  type VerseDirection,
} from '@core/bible';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';

/** Reads one additional verse without applying a stale lookup to the view. */
export async function lookupAdjacentPassage({
  passage,
  direction,
  scope,
  lookup,
  current,
}: {
  readonly passage: BibleLookupPassage;
  readonly direction: VerseDirection;
  readonly scope?: 'book' | 'chapter';
  readonly lookup: LlpApi['bible']['lookup'];
  readonly current: () => boolean;
}) {
  const book = passageBook(passage);
  if (!book) return null;
  const read = (input: string) =>
    withinLookupTimeout(() =>
      lookup({translation: passage.translation, input}),
    );
  let bounds: ReferenceBounds | undefined;
  if (
    passage.translation !== LIVE_BIBLE_ID &&
    liveBibleOf(passage.translation)
  ) {
    const parsed = parseReference(passage.ref);
    if (!parsed.ok) return null;
    const {chapter, endChapter, verse} = parsed.value;
    const first = passage.verses[0];
    const coveredStart = Math.min(verse ?? 1, first?.verse ?? Infinity);
    const target =
      direction === 'next'
        ? endChapter
        : coveredStart > 1
          ? chapter
          : chapter - 1;
    if (target < 1 || (scope === 'chapter' && target < chapter)) return null;
    const {chapterBounds} = await read(`${book.korean} ${target}`);
    if (chapterBounds?.bookId !== book.id || chapterBounds.chapter !== target) {
      throw new Error('Bible chapter counts are unavailable');
    }
    bounds = {
      bookId: book.id,
      chapterVerses: Array.from(
        {length: liveChapterCount(passage.translation, book.id) ?? 0},
        (_, index) => (index + 1 === target ? chapterBounds.verses : undefined),
      ),
    };
  } else {
    bounds = (await read(book.korean)).bounds;
  }
  if (!current()) return null;
  if (!bounds) throw new Error('Bible chapter counts are unavailable');
  const input = adjacentVerseRange(passage, bounds, {
    direction,
    scope,
  });
  if (input === null) return null;
  const reply = await read(input);
  if (!current()) return null;
  if (!reply.result.ok) throw new Error(reply.result.error.message);
  return reply.result.value;
}
