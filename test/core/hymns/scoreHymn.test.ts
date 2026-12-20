import {expect, it} from 'vitest';
import {scoreHymn} from '@core/hymns';

it.each([
  ['001장', 1],
  ['288장', 288],
  ['찬445장(배경O)', 445],
])('reads a score hymn from %s', (title, number) => {
  expect(scoreHymn(title)).toEqual({hymnal: 'new', number});
});

it.each(['임재악보', '000장', '646장', '1000장'])(
  'rejects an invalid hymn name %s',
  title => {
    expect(scoreHymn(title)).toBeUndefined();
  },
);
