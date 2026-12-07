import {describe, expect, it} from 'vitest';
import * as v from 'valibot';
import {bibleVerseReferenceSchema} from '@core/schema/slides/slide';
import {DEFAULT_BIBLE_ID} from '@core/schema/common/ids';

describe('Bible slide verse references', () => {
  const reference = {
    translation: DEFAULT_BIBLE_ID,
    book: 45,
    chapter: 9,
    verse: 4,
  };

  it('keeps both joined endpoints and accepts references with only a start', () => {
    expect(v.parse(bibleVerseReferenceSchema, reference)).toEqual(reference);
    const joined = {...reference, endVerse: 5};
    expect(v.parse(bibleVerseReferenceSchema, joined)).toEqual(joined);
  });

  it.each([4, 3, 5.5, 40_001])('rejects invalid endpoint %s', endVerse => {
    expect(
      v.safeParse(bibleVerseReferenceSchema, {...reference, endVerse}).success,
    ).toBe(false);
  });
});
