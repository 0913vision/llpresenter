import {BIBLE_VERSE_COUNTS} from '@core/bible';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {
  isMovedVerse,
  numberedBibleVerses,
  type LiveBibleChapter,
} from '@core/schema/bible/liveBibleChapter';

interface ChapterAddress {
  readonly translation: string;
  readonly book: number;
  readonly chapter: number;
}

const COG_VERSE_COUNTS: Readonly<
  Record<number, Readonly<Record<number, number>>>
> = {
  // NOTE(0913vision): The source pages for these chapter bounds are cited in docs/spec/02-data.md.
  4: {17: 28},
  29: {3: 5, 4: 21},
};

export function matchesLiveVerseCount(
  {translation, book, chapter}: ChapterAddress,
  verses: LiveBibleChapter,
): boolean {
  const gae = BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1];
  const isCog = translation === 'bsk-cog';
  const numbered = numberedBibleVerses(verses);
  if (
    numbered.length !== verses.length &&
    (!isCog ||
      verses.some(
        slot => isMovedVerse(slot) && slot.label.startsWith(`${chapter}:`),
      ))
  ) {
    return false;
  }
  if (translation === LIVE_BIBLE_ID) return numbered.length === gae;

  const editionCount = isCog ? COG_VERSE_COUNTS[book]?.[chapter] : undefined;
  const reference = editionCount ?? gae;
  if (reference === undefined) return false;

  const covered = numbered.reduce((count, slot, index) => {
    if (typeof slot === 'string') return count + (slot.trim() === '' ? 0 : 1);
    return count + slot.endVerse - index;
  }, 0);
  if (covered * 2 < reference) return false;

  return editionCount === undefined
    ? numbered.length <= reference * 2
    : numbered.length === editionCount;
}
