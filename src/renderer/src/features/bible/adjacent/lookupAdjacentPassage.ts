import type {LlpApi} from '@contracts/ipc/api';
import type {BibleLookupPassage} from '@core/schema/bible/bibleLookup';
import {
  adjacentVerseRange,
  passageBook,
  type VerseDirection,
} from '@core/bible';
import {withinLookupTimeout} from '@renderer/session/lookupTimeout';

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
  const metadata = await withinLookupTimeout(() =>
    lookup({translation: passage.translation, input: book.korean}),
  );
  if (!current()) return null;
  if (!metadata.bounds) throw new Error('Bible chapter counts are unavailable');
  const input = adjacentVerseRange(passage, metadata.bounds, {
    direction,
    scope,
  });
  if (input === null) return null;
  const reply = await withinLookupTimeout(() =>
    lookup({translation: passage.translation, input}),
  );
  if (!current()) return null;
  if (!reply.result.ok) throw new Error(reply.result.error.message);
  return reply.result.value;
}
