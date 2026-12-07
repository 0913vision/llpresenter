import type {Translation} from '@core/schema/bible/bible';
import {DEFAULT_BIBLE_ID} from '@core/schema/common/ids';
import {BIBLE_BOOKS} from './bibleBooks';

const COG_CHAPTER_COUNTS: Readonly<Partial<Record<number, number>>> = {
  29: 4,
  39: 3,
};

/** The file registered by default on a new installation. */
export const DEFAULT_BIBLE: Translation = {
  id: DEFAULT_BIBLE_ID,
  name: '개역개정',
  lang: '한국어',
  file: 'gae.llbible',
  default: true,
};

/** Validates the chapter division of a stored edition. */
export function editionChapterCount(id: string, book: number) {
  const editionCount = id === 'cog' ? COG_CHAPTER_COUNTS[book] : undefined;
  return editionCount ?? BIBLE_BOOKS[book - 1]?.chapters;
}
