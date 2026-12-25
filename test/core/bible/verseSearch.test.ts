import {expect, it} from 'vitest';
import {findVerses, indexVerse, verseQuery, verseSnippet} from '@core/bible';

it('requires every word in any order across spaces and punctuation', () => {
  const first = indexVerse('a', '파란, 하늘 아래');
  const index = [first, indexVerse('b', '파란 지붕')];
  const {words} = verseQuery('아래 파란하,늘');
  expect(findVerses(index, words, 20)).toEqual({
    count: 1,
    hits: [{ref: 'a', text: '파란, 하늘 아래'}],
  });
  expect(
    verseSnippet(first.text, words)
      .filter(part => part.matched)
      .map(part => part.text),
  ).toEqual(['파란, 하늘', '아래']);
  expect(findVerses(index, verseQuery('ㅍㄹ').words, 20).count).toBe(0);
  expect(findVerses(index, verseQuery('파').words, 20).count).toBe(0);
  expect(findVerses(index, verseQuery('파 란').words, 1).count).toBe(2);
});
it.each(['요 3:16', '요한복음 3 16', '창 1'])(
  'offers %s as a passage first',
  input => {
    expect(verseQuery(input)).toEqual({reference: input, words: []});
  },
);
