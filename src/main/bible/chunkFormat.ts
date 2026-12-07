import {
  parseBibleChunkHeader as parseHeader,
  type BibleChunkHeader,
} from '@core/schema/bible/bibleChunks';
import {editionChapterCount} from '@core/bible';

/** Adds canonical chapter-count checks to the shared container validation. */
export function parseBibleChunkHeader(
  bytes: Uint8Array,
  bodyBytes: number,
  installedId: string,
): BibleChunkHeader {
  const header = parseHeader(bytes, bodyBytes, installedId);
  for (const book of header.books) {
    if (book.chapters.length !== editionChapterCount(header.id, book.id)) {
      throw new Error('Invalid Bible chapter count');
    }
  }
  return header;
}
