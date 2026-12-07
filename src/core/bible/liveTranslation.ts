import type {Translation} from '@core/schema/bible/bible';
import {createTranslationId, LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {BIBLE_BOOKS} from './bibleBooks';

/** The text the live translation holds. */
export const LIVE_BIBLE_TEXT = '개역개정';

/** The built-in 개역개정 translation shown live. */
export const LIVE_BIBLE: Translation = {
  id: LIVE_BIBLE_ID,
  name: `${LIVE_BIBLE_TEXT} (실시간)`,
  lang: 'ko',
  file: 'bsk-gae.llbible',
  default: false,
};

function liveBible(id: string, name: string): Translation {
  return {
    id: createTranslationId(id),
    name: `${name} (실시간)`,
    lang: 'ko',
    file: `${id}.llbible`,
    default: false,
  };
}

const liveBibles = [
  {code: 'GAE', name: LIVE_BIBLE_TEXT, translation: LIVE_BIBLE},
  {
    code: 'HAN',
    name: '개역한글',
    translation: liveBible('bsk-han', '개역한글'),
  },
  {
    code: 'SAE',
    name: '표준새번역',
    translation: liveBible('bsk-sae', '표준새번역'),
  },
  {
    code: 'COG',
    name: '공동번역',
    translation: liveBible('bsk-cog', '공동번역'),
  },
] as const;

/** The online source and cache identity for a built-in translation. */
export function liveBibleOf(id: string) {
  return liveBibles.find(bible => bible.translation.id === id);
}

/** The same edition available from the live source for a configured file. */
export function liveBibleForFile(translation: Translation) {
  return liveBibles.find(
    bible =>
      bible.name === translation.name ||
      (bible.code === 'GAE' && translation.id === 'gae') ||
      (bible.code === 'HAN' && translation.id === 'krv'),
  );
}

/** Chapter limits from the source's book selector, in canonical book order. */
export function liveChapterCount(
  id: string,
  bookId: number,
): number | undefined {
  const book = BIBLE_BOOKS[bookId - 1];
  if (book?.id !== bookId) return undefined;
  if (liveBibleOf(id)?.code === 'COG') {
    if (bookId === 29) return 4;
    if (bookId === 39) return 3;
  }
  return book.chapters;
}

/** Adds the live translation to the list unless it is already there. */
export function withLiveBible(
  translations: readonly Translation[],
): readonly Translation[] {
  return [
    ...translations,
    ...liveBibles
      .map(bible => bible.translation)
      .filter(bible => !translations.some(item => item.id === bible.id)),
  ];
}
