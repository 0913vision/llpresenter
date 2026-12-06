import {readFile, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {BIBLE_VERSE_COUNTS} from '@core/bible';
import {
  parseLiveBibleChapter,
  type LiveBibleChapter,
} from '@core/schema/bible/liveBibleChapter';
import {writeFileAtomically} from '../base/files/atomicWrite';

const MAX_BYTES = 8_388_608;

function location(
  folder: string,
  book: number,
  chapter: number,
): string | null {
  if (
    !Number.isSafeInteger(book) ||
    !Number.isSafeInteger(chapter) ||
    book < 1 ||
    chapter < 1 ||
    BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1] === undefined
  ) {
    return null;
  }
  return join(folder, 'live', `${book}-${chapter}.json`);
}
/** Cached chapters are untrusted input and never trigger a network request. */
export async function readLiveChapter(
  folder: string,
  book: number,
  chapter: number,
): Promise<LiveBibleChapter | null> {
  const file = location(folder, book, chapter);
  if (file === null) return null;
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_BYTES) return null;
    const value = parseLiveBibleChapter(
      JSON.parse(await readFile(file, 'utf8')),
    );
    return value !== null &&
      value.length === BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1]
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
  }: {
    readonly book: number;
    readonly chapter: number;
    readonly verses: LiveBibleChapter;
  },
): Promise<void> {
  const file = location(folder, book, chapter);
  if (
    file === null ||
    verses.length !== BIBLE_VERSE_COUNTS[book - 1]?.[chapter - 1] ||
    parseLiveBibleChapter(verses) === null
  ) {
    return;
  }
  const data = JSON.stringify(verses);
  if (Buffer.byteLength(data) > MAX_BYTES) return;
  await writeFileAtomically(file, data);
}
