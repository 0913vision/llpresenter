import * as v from 'valibot';
import {bibleVerseTextSchema, joinedVerseEndSchema} from './bibleLookup';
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

export const numberedBibleVerseSchema = v.union([
  bibleVerseTextSchema,
  joinedVerseSchema,
]);

type NumberedVerse = ReadonlyKnown<
  v.InferOutput<typeof numberedBibleVerseSchema>
>;

/** Indexed verse slots for a chapter in address order. */
export type NumberedBibleChapter = readonly NumberedVerse[];

export function validJoinedVerses(slots: NumberedBibleChapter): boolean {
  let joinedThrough = 0;
  for (const [index, slot] of slots.entries()) {
    if (index < joinedThrough) {
      if (slot !== '') return false;
    } else if (typeof slot !== 'string') {
      if (slot.endVerse <= index + 1 || slot.endVerse > slots.length) {
        return false;
      }
      joinedThrough = slot.endVerse;
    }
  }
  return true;
}
