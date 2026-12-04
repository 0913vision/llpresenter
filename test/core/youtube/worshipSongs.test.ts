import {expect, it} from 'vitest';
import {
  createServiceItemId,
  createSlideId,
  createSongId,
  createThemeId,
  LIVE_BIBLE_ID,
} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import {worshipSongs} from '@core/youtube';

it('lists the two Friday songs and keeps hymn 545 as the closing song', () => {
  const songs = worshipSongs(
    serviceOrder([
      '돌아서지 않으리',
      '약한 나로 강하게',
      {kind: 'sermon'},
      {kind: 'header', name: '찬양과 기도'},
      {kind: 'song', name: '새찬송가 545장', hymnNumber: 545},
    ]),
  );

  expect(songs).toEqual({
    songs: [{title: '돌아서지 않으리'}, {title: '약한 나로 강하게'}],
    closingSong: {title: '새찬송가 545장', hymnNumber: 545},
  });
});

it('stops the Sunday list at the reading and uses the offering song as the closing song', () => {
  const titles = [
    '임재',
    '우리 주 하나님',
    '주님 같은 반석은 없도다',
    '믿음 따라',
    '예수로 살리',
  ];
  const songs = worshipSongs(
    serviceOrder([
      ...titles,
      {kind: 'bible'},
      '본문 후 응답송',
      {kind: 'sermon'},
      {kind: 'song', name: '새찬송가 204장', hymnNumber: 204},
      {kind: 'header', name: '헌금'},
      '이런 교회 되게 하소서',
      '  ',
    ]),
  );

  expect(songs).toEqual({
    songs: titles.map(title => ({title})),
    closingSong: {title: '이런 교회 되게 하소서'},
  });
});

it('lists the repeated Wednesday title once and retains the first occurrence', () => {
  const songs = worshipSongs(
    serviceOrder([
      '내 삶의 이유라',
      '다음 곡',
      '내 삶의 이유라',
      {kind: 'sermon'},
      '내 삶의 이유라',
    ]),
  );

  expect(songs).toEqual({
    songs: [{title: '내 삶의 이유라'}, {title: '다음 곡'}],
    closingSong: {title: '내 삶의 이유라'},
  });
});

it('lists every distinct song when there is no sermon or passage', () => {
  const songs = worshipSongs(
    serviceOrder([' ', '첫 곡', {kind: 'header', name: '말씀'}, '둘째 곡']),
  );

  expect(songs).toEqual({songs: [{title: '첫 곡'}, {title: '둘째 곡'}]});
});

it('leaves the closing song absent when the sermon ends the order', () => {
  expect(worshipSongs(serviceOrder(['첫 곡', {kind: 'sermon'}]))).toEqual({
    songs: [{title: '첫 곡'}],
  });
});

type OrderRow =
  | string
  | {kind: 'bible' | 'sermon'}
  | {kind: 'header'; name: string}
  | {kind: 'song'; name: string; hymnNumber: number};

function serviceOrder(rows: readonly OrderRow[]): ServiceItem[] {
  return rows.map((row, index) => {
    const uuid = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
    const id = createServiceItemId(uuid);
    const song = createSongId(uuid);
    if (typeof row === 'string') {
      return {id, kind: 'song', name: row, slides: [], song};
    }
    switch (row.kind) {
      case 'header':
        return {id, ...row};
      case 'song':
        return {
          id,
          kind: row.kind,
          name: row.name,
          song,
          slides: [
            {
              id: createSlideId(uuid),
              theme: createThemeId(uuid),
              texts: {},
              hymn: {hymnal: 'new', number: row.hymnNumber},
            },
          ],
        };
      case 'bible':
      case 'sermon':
        return {
          id,
          kind: row.kind,
          name: '',
          slides: [],
          passage: {
            translation: LIVE_BIBLE_ID,
            ref: '요한복음 3:16',
            verseNumbers: false,
            translationName: false,
          },
        };
    }
  });
}
