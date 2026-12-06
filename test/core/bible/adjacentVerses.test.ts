import {describe, expect, it} from 'vitest';
import {adjacentVerseRange} from '@core/bible/adjacentVerses';
import {lookupRequest} from '@fixtures/core/bibleLookups';
import {formLookupReply} from '@fixtures/core/bibleReplies';

async function passage(input: string) {
  const reply = await formLookupReply(lookupRequest(input));
  if (!reply.result.ok) throw Error('Invalid adjacent-verse fixture');
  return reply.result.value;
}

describe('adjacentVerseRange', () => {
  it('extends beyond the whole joined block when an endpoint is inside it', () => {
    const joined = {
      ref: '창세기 1:5',
      verses: [{chapter: 1, verse: 4, endVerse: 5, text: 'Joined'}],
    };
    const bounds = {bookId: 1, chapterVerses: [31]};
    expect(adjacentVerseRange(joined, bounds, {direction: 'previous'})).toBe(
      '창세기 1:3-5',
    );
    expect(adjacentVerseRange(joined, bounds, {direction: 'next'})).toBe(
      '창세기 1:4-6',
    );
  });
  it.each([
    ['previous', '요한복음 3:2-3', '요한복음 3:1-3'],
    ['next', '요한복음 3:34-35', '요한복음 3:34-36'],
  ] as const)(
    'extends %s within a chapter and stops at its edge',
    async (direction, input, expected) => {
      const {bounds} = await formLookupReply(lookupRequest('요한복음'));
      expect(
        adjacentVerseRange(await passage(input), bounds, {
          direction,
          scope: 'chapter',
        }),
      ).toBe(expected);
      expect(
        adjacentVerseRange(await passage(expected), bounds, {
          direction,
          scope: 'chapter',
        }),
      ).toBeNull();
    },
  );

  it('extends canonical range endpoints past omitted text and whole-chapter references', async () => {
    const reply = await formLookupReply(lookupRequest('요한복음 3'));
    if (!reply.result.ok || !reply.bounds) {
      throw Error('Invalid whole chapter fixture');
    }
    expect(
      adjacentVerseRange(reply.result.value, reply.bounds, {
        direction: 'previous',
      }),
    ).toBe('요한복음 2:8-3:36');
    expect(
      adjacentVerseRange(reply.result.value, reply.bounds, {direction: 'next'}),
    ).toBe('요한복음 3:1-4:1');
    const range = await passage('요한복음 3:16-18');
    const omitted = {...range, verses: range.verses.slice(1, 2)};
    expect(
      adjacentVerseRange(omitted, reply.bounds, {direction: 'previous'}),
    ).toBe('요한복음 3:15-18');
    expect(adjacentVerseRange(omitted, reply.bounds, {direction: 'next'})).toBe(
      '요한복음 3:16-19',
    );
    expect(
      adjacentVerseRange(
        range,
        {...reply.bounds, bookId: 1},
        {direction: 'next'},
      ),
    ).toBeNull();
  });
});
