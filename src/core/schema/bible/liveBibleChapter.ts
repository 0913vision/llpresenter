import * as v from 'valibot';
import {
  BIBLE_LOOKUP_LIMITS,
  bibleVerseTextSchema,
  joinedVerseEndSchema,
} from './bibleLookup';
import {jsonObject} from '../common/primitives';
import type {ReadonlyKnown} from '../common/fileFormat';

const joinedVerseSchema = jsonObject({
  text: v.pipe(
    bibleVerseTextSchema,
    v.check(text => text.trim() !== ''),
  ),
  endVerse: joinedVerseEndSchema,
});

const liveBibleChapterSchema = v.pipe(
  v.array(v.union([bibleVerseTextSchema, joinedVerseSchema])),
  v.minLength(1),
  v.maxLength(BIBLE_LOOKUP_LIMITS.verses),
  v.check(slots => {
    let joinedThrough = 0;
    let hasText = false;
    for (const [index, slot] of slots.entries()) {
      if (index < joinedThrough) {
        if (slot !== '') return false;
      } else if (typeof slot === 'string') {
        hasText ||= slot.trim() !== '';
      } else {
        if (slot.endVerse <= index + 1 || slot.endVerse > slots.length) {
          return false;
        }
        joinedThrough = slot.endVerse;
        hasText = true;
      }
    }
    return hasText;
  }, 'Expected verse text and empty slots for any joined continuations'),
);

/** Verse slots in a chapter. A joined block holds its text at the first slot. */
export type LiveBibleChapter = ReadonlyKnown<
  v.InferOutput<typeof liveBibleChapterSchema>
>;

export function parseLiveBibleChapter(value: unknown): LiveBibleChapter | null {
  const parsed = v.safeParse(liveBibleChapterSchema, value, {abortEarly: true});
  return parsed.success ? parsed.output : null;
}
