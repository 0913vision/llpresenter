import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {BIBLE_VERSE_COUNTS, liveBibleOf, liveChapterCount} from '@core/bible';
import {LIVE_BIBLE_ID} from '@core/schema/common/ids';
import {
  parseLiveBibleChapter,
  type LiveBibleChapter,
} from '@core/schema/bible/liveBibleChapter';
import {writeFileAtomically} from '../base/files/atomicWrite';

const MAX_BYTES = 8_388_608;

interface ChapterAddress {
  readonly book: number;
  readonly chapter: number;
  readonly translation?: string;
}

function location(
  folder: string,
  {book, chapter, translation = LIVE_BIBLE_ID}: ChapterAddress,
): string | null {
  const source = liveBibleOf(translation);
  if (
    !source ||
    !Number.isSafeInteger(book) ||
    !Number.isSafeInteger(chapter) ||
    book < 1 ||
    chapter < 1 ||
    chapter > (liveChapterCount(translation, book) ?? 0)
  ) {
    return null;
  }
  const cache =
    source.code === 'GAE' ? 'live' : `live-${source.code.toLowerCase()}`;
  return join(folder, cache, `${book}-${chapter}.json`);
}
/** Cached chapters are untrusted input and never trigger a network request. */
export async function readLiveChapter(
  folder: string,
  address: ChapterAddress,
): Promise<LiveBibleChapter | null> {
  const {book, chapter, translation = LIVE_BIBLE_ID} = address;
  const file = location(folder, address);
  if (file === null) return null;
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_BYTES) return null;
    const value = parseLiveBibleChapter(
      JSON.parse(await readFile(file, 'utf8')),
    );
    return value !== null &&
      (translation !== LIVE_BIBLE_ID ||
        value.length === BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1])
      ? value
      : null;
  } catch {
    return null;
  }
}

/** Atomic best-effort cache write: output remains usable even if disk fails. */
export async function writeLiveChapter(
  folder: string,
  {
    book,
    chapter,
    verses,
    translation = LIVE_BIBLE_ID,
  }: ChapterAddress & {
    readonly verses: LiveBibleChapter;
  },
): Promise<void> {
  const file = location(folder, {book, chapter, translation});
  if (
    file === null ||
    (translation === LIVE_BIBLE_ID &&
      verses.length !== BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1]) ||
    parseLiveBibleChapter(verses) === null
  ) {
    return;
  }
  const data = JSON.stringify(verses);
  if (Buffer.byteLength(data) > MAX_BYTES) return;
  await writeFileAtomically(file, data);
}
