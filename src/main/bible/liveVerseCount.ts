import {BIBLE_VERSE_COUNTS} from '@core/bible';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import type {LiveBibleChapter} from '@core/schema/bible/liveBibleChapter';

interface ChapterAddress {
  readonly translation: string;
  readonly book: number;
  readonly chapter: number;
}

const COG_JOEL_COUNTS: Readonly<Record<number, number>> = {
  // NOTE(0913vision): Korean Bible Society's COG Joel chapter counts are cited in docs/spec/02-data.md.
  3: 5,
  4: 21,
};

export function matchesLiveVerseCount(
  {translation, book, chapter}: ChapterAddress,
  verses: LiveBibleChapter,
): boolean {
  const gae = BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1];
  if (translation === LIVE_BIBLE_ID) return verses.length === gae;

  const editionCount =
    translation === 'bsk-cog' && book === 29
      ? COG_JOEL_COUNTS[chapter]
      : undefined;
  const reference = editionCount ?? gae;
  if (reference === undefined) return false;

  const covered = verses.reduce((count, slot, index) => {
    if (typeof slot === 'string') return count + (slot.trim() === '' ? 0 : 1);
    return count + slot.endVerse - index;
  }, 0);
  if (covered * 2 < reference) return false;

  return editionCount === undefined
    ? verses.length <= reference * 2
    : verses.length === editionCount;
}
