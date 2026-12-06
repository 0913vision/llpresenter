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
  label: v.exactOptional(v.never()),
});

export const MOVED_VERSE_LABEL = /^([1-9]\d*):([1-9]\d*)$/u;

const movedVerseSchema = jsonObject({
  text: v.pipe(
    bibleVerseTextSchema,
    v.check(text => text.trim() !== ''),
  ),
  label: v.pipe(
    v.string(),
    v.check(label => {
      const [, chapter, verse] = MOVED_VERSE_LABEL.exec(label) ?? [];
      return (
        Number(chapter) <= BIBLE_LOOKUP_LIMITS.chapters &&
        Number(verse) <= BIBLE_LOOKUP_LIMITS.verses
      );
    }, 'Expected a bounded chapter:verse label'),
  ),
  endVerse: v.exactOptional(v.never()),
});

type MovedVerse = ReadonlyKnown<v.InferOutput<typeof movedVerseSchema>>;

type NumberedVerse =
  string | ReadonlyKnown<v.InferOutput<typeof joinedVerseSchema>>;

/** Indexed verse slots for a chapter in address order. */
export type NumberedBibleChapter = readonly NumberedVerse[];

export function isMovedVerse(
  slot: NumberedVerse | MovedVerse,
): slot is MovedVerse {
  return typeof slot !== 'string' && slot.label !== undefined;
}

const liveBibleChapterSchema = v.pipe(
  v.array(v.union([bibleVerseTextSchema, joinedVerseSchema, movedVerseSchema])),
  v.minLength(1),
  v.maxLength(BIBLE_LOOKUP_LIMITS.verses),
  v.check(slots => {
    const numbered = numberedBibleVerses(slots);
    const moved = new Set<string>();
    for (const slot of slots) {
      if (!isMovedVerse(slot)) continue;
      if (moved.has(slot.label)) return false;
      moved.add(slot.label);
    }
    let joinedThrough = 0;
    let hasText = moved.size > 0;
    for (const [index, slot] of numbered.entries()) {
      if (index < joinedThrough) {
        if (slot !== '') return false;
      } else if (typeof slot === 'string') {
        hasText ||= slot.trim() !== '';
      } else {
        if (slot.endVerse <= index + 1 || slot.endVerse > numbered.length) {
          return false;
        }
        joinedThrough = slot.endVerse;
        hasText = true;
      }
    }
    return hasText;
  }, 'Expected verse text and empty slots for any joined continuations'),
);

/** Page order, with moved verses interleaved between regular numbered slots. */
export type LiveBibleChapter = ReadonlyKnown<
  v.InferOutput<typeof liveBibleChapterSchema>
>;

/** Numbered slots exclude moved verses, which have their own printed address. */
export function numberedBibleVerses(
  slots: LiveBibleChapter,
): NumberedBibleChapter {
  return slots.filter((slot): slot is NumberedVerse => !isMovedVerse(slot));
}

export function parseLiveBibleChapter(value: unknown): LiveBibleChapter | null {
  const parsed = v.safeParse(liveBibleChapterSchema, value, {abortEarly: true});
  return parsed.success ? parsed.output : null;
}
