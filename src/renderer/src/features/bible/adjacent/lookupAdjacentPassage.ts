import {verseFailed, verseLoaded} from './verseLookup';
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
  const read = (input: string) =>
    withinLookupTimeout(() =>
      lookup({translation: passage.translation, input}),
    );
  let reason: string | undefined;
  try {
    const {bounds, result} = await read(book.korean);
    if (!current()) return null;
    if (!bounds) {
      if (!result.ok) reason = result.error.message;
      throw new Error('Bible chapter counts are unavailable');
    }
    const input = adjacentVerseRange(passage, bounds, {direction, scope});
    if (input === null) return null;
    const reply = await read(input);
    if (!current()) return null;
    if (!reply.result.ok) {
      reason = reply.result.error.message;
      throw new Error(reason);
    }
    verseLoaded();
    return reply.result.value;
  } catch (cause) {
    if (current()) verseFailed(reason);
    throw cause;
  }
}
