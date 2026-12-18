import {compareSongList, songListHymn} from '@core/hymns';
import {slideOf} from '@fixtures/core/slides';
import {expect, it} from 'vitest';

it('prefers stored hymns over title references and inferred titles', () => {
  const hymn = {hymnal: 'unified', number: 91} as const;
  expect(
    songListHymn({
      format: 'llsong',
      title: '새찬송가 301장',
      titleSlide: slideOf(1, 'songTitle', {hymn}),
    }),
  ).toEqual(hymn);
});

it.each([
  ['가상 곡 (통일찬송가 91장)', {hymnal: 'unified', number: 91}],
  ['지금까지 지내온 것', {hymnal: 'new', number: 301}],
  ['지금까지, 지내온것!', {hymnal: 'new', number: 301}],
  ['성부 성자와 성령', undefined],
  ['가상 곡', undefined],
  ['새찬송가 999장', undefined],
] as const)('recognizes the hymn of %s', (title, hymn) => {
  expect(songListHymn({format: 'llsong', title})).toEqual(hymn);
});

it('uses the title slide notation before the unique song title', () => {
  expect(
    songListHymn({
      format: 'llsong',
      title: '지금까지 지내온 것',
      titleSlide: slideOf(1, 'songTitle', {texts: {제목: '10장'}}),
    }),
  ).toEqual({hymnal: 'new', number: 10});
});

it('orders hymns by hymnal and number, then other titles, with ties by id', () => {
  const rows = [
    {id: 'g', title: '가상 곡 10'},
    {id: 'd', title: '가상 곡', hymn: {hymnal: 'unified', number: 1}},
    {id: 'c', title: '지금까지 지내온 것', hymn: {hymnal: 'new', number: 301}},
    {id: 'b', title: '전능왕 오셔서', hymn: {hymnal: 'new', number: 10}},
    {id: 'a', title: '찬양 성부 성자 성령', hymn: {hymnal: 'new', number: 2}},
    {id: 'f', title: '가상 곡 2'},
    {id: 'e', title: '가상 곡 2'},
    {id: 'aa', title: '가상 곡', hymn: {hymnal: 'new', number: 2}},
    {id: 'h', title: '나무 곡'},
  ] as const;
  expect([...rows].sort(compareSongList).map(row => row.id)).toEqual([
    'a',
    'aa',
    'b',
    'c',
    'd',
    'e',
    'f',
    'g',
    'h',
  ]);
});
