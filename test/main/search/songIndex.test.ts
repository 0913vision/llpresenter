import {lyricsSlide, slideOf} from '@fixtures/core/slides';
import {setImmediate} from 'node:timers/promises';
import {describe, expect, it} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import {
  LIBRARY_SEARCH_LIMITS,
  parseLibrarySearchResult,
} from '@core/schema/songs/librarySearch';
import type {Song} from '@core/schema/songs/song';
import {buildSongSearchIndex} from '@main/search/songIndex';

function song(
  number: number,
  title: string,
  lines: readonly string[] = [],
): Song {
  return {
    format: 'llsong',
    schemaVersion: 1,
    id: createSongId(
      `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    ),
    title,
    slides: [lyricsSlide(1, lines)],
  };
}

describe('SongSearchIndex', () => {
  it('matches exact hymn numbers independently of the song title', async () => {
    const makeHymn = (
      id: number,
      hymnal: 'new' | 'unified',
      number: number,
    ) => ({
      ...song(id, `Hymn ${id}`),
      titleSlide: slideOf(2, 'songTitle', {hymn: {hymnal, number}}),
    });
    const current = makeHymn(1, 'new', 91);
    const unified = makeHymn(2, 'unified', 91);
    const longer = makeHymn(3, 'new', 191);
    const index = await buildSongSearchIndex([
      longer,
      unified,
      current,
      song(4, 'Ordinary song'),
    ]);
    const ids = (query: string) =>
      index.search({query}).matches.map(match => match.songId);
    expect(ids('91')).toEqual([current.id, unified.id]);
    expect(ids('91장')).toEqual([current.id, unified.id]);
    expect(ids('새찬송가 91')).toEqual([current.id]);
    expect(ids('새91')).toEqual([current.id]);
    expect(ids('통일찬송가 91장')).toEqual([unified.id]);
    expect(ids('Hymn 1')).toEqual([current.id]);
    expect(ids('새찬송가 9')).toEqual([]);
    expect(index.search({query: '91'}).matches).toMatchObject([
      {songId: current.id, hymn: {hymnal: 'new', number: 91}},
      {songId: unified.id, hymn: {hymnal: 'unified', number: 91}},
    ]);
    index.upsert(song(1, 'Hymn 1'));
    expect(ids('새찬송가 91')).toEqual([]);
    expect(index.search({query: 'Hymn 1'}).matches[0]).not.toHaveProperty(
      'hymn',
    );
  });

  it('finds hymns by their bundled title with a custom or empty song title', async () => {
    const titleSlide = slideOf(2, 'songTitle', {
      hymn: {hymnal: 'new', number: 1},
    });
    const custom = {...song(1, '예배 시작'), titleSlide};
    const untitled = {...song(2, ''), titleSlide};
    const index = await buildSongSearchIndex([
      custom,
      untitled,
      song(3, '다른 곡'),
    ]);

    for (const query of [
      '만복의 근원 하나님',
      'ㅁㅂㅇㄱㅇㅎㄴㄴ',
      '1',
      '1장',
      '새찬송가 1',
      '새1',
    ]) {
      expect(index.search({query}).matches).toMatchObject([
        {songId: untitled.id, match: {kind: 'title'}},
        {songId: custom.id, match: {kind: 'title'}},
      ]);
    }
    expect(index.search({query: '통일찬송가 1'}).matches).toEqual([]);
  });

  it('indexes imported hymn references and prefers stored metadata', async () => {
    const annotated = song(1, '예배 찬양 (새찬송가 1장)');
    const numberOnly = song(2, '새찬송가 1장');
    const other = song(3, '새찬송가 11장');
    const invalid = song(4, '제목 (새찬송가 999장)');
    const override = {
      ...song(5, '처음 제목 (새찬송가 1장)'),
      titleSlide: slideOf(2, 'songTitle', {
        hymn: {hymnal: 'unified', number: 6},
      }),
    };
    const slideText = {
      ...song(6, '다른 제목'),
      titleSlide: slideOf(2, 'songTitle', {
        texts: {제목: '만복의 근원 하나님 (새찬송가 1장)'},
      }),
    };
    const index = await buildSongSearchIndex([
      annotated,
      numberOnly,
      other,
      invalid,
      override,
      slideText,
    ]);
    for (const query of ['1장', '새1', '만복의 근원 하나님']) {
      const {matches} = index.search({query});
      expect(matches.map(match => match.songId).sort()).toEqual(
        [annotated.id, numberOnly.id, slideText.id].sort(),
      );
      expect(matches.every(match => match.hymn?.number === 1)).toBe(true);
    }
    expect(index.search({query: '통일6'}).matches[0]?.songId).toBe(override.id);
    expect(index.search({query: '999장'}).matches[0]?.hymn).toBeUndefined();
  });
  it('finds title and lyric initials with the required hymn example', async () => {
    const title = song(1, '만복의 근원 하나님');
    const lyrics = song(2, '새 노래', ['만복의 근원 하나님']);
    const index = await buildSongSearchIndex([lyrics, title]);
    const result = index.search({query: 'ㅁ ㅂ ㅇ'});
    expect(result.matches.map(match => match.songId)).toEqual([
      title.id,
      lyrics.id,
    ]);
    expect(result.matches[1]?.match).toEqual({
      kind: 'lyrics',
      line: '만복의 근원 하나님',
    });
    expect(parseLibrarySearchResult(result).ok).toBe(true);
  });

  it('finds inferred hymn numbers and returns matches by title', async () => {
    const inferred = song(1, '지금까지 지내온 것', ['가상 검색어']);
    const numbered = song(2, '새찬송가 2장', ['가상 검색어']);
    const ordinary = song(3, '가상 검색어');
    const index = await buildSongSearchIndex([ordinary, inferred, numbered]);
    expect(index.search({query: '301'}).matches).toMatchObject([
      {songId: inferred.id, hymn: {hymnal: 'new', number: 301}},
    ]);
    expect(
      index.search({query: '가상 검색어'}).matches.map(match => match.songId),
    ).toEqual([ordinary.id, numbered.id, inferred.id]);
  });

  it.each([
    ['ㄲ', '까치'],
    ['ㄸ', '딱'],
    ['ㅃ', '빨강'],
    ['ㅆ', '쌓음'],
    ['ㅉ', '짜임'],
  ])('keeps the double initial %s distinct', async (initial, title) => {
    const index = await buildSongSearchIndex([song(1, title)]);
    expect(index.search({query: initial}).matches).toHaveLength(1);
    const single = {ㄲ: 'ㄱ', ㄸ: 'ㄷ', ㅃ: 'ㅂ', ㅆ: 'ㅅ', ㅉ: 'ㅈ'};
    const plain = Object.entries(single).find(
      ([double]) => double === initial,
    )?.[1];
    if (plain === undefined) throw new Error('Missing single initial');
    expect(index.search({query: plain}).matches).toEqual([]);
  });

  it('normalizes NFC, case, and whitespace but treats mixed initials literally', async () => {
    const index = await buildSongSearchIndex([
      song(1, '새 노래'),
      song(2, 'Café Song'),
      song(3, '만복'),
      song(4, '만ㅂ'),
    ]);
    expect(
      index.search({query: '새노래'.normalize('NFD')}).matches[0]?.title,
    ).toBe('새 노래');
    expect(index.search({query: 'CAFE\u0301\tSONG'}).matches[0]?.title).toBe(
      'Café Song',
    );
    expect(
      index.search({query: '만ㅂ'}).matches.map(match => match.title),
    ).toEqual(['만ㅂ']);
    expect(index.search({query: ' \t\n'}).matches).toEqual([]);
  });

  it('mixes title and lyric matches in Korean numeric title order', async () => {
    const index = await buildSongSearchIndex([
      song(1, '가나다', ['첫 찬송 줄', '다음 찬송 줄']),
      song(2, '찬송 10'),
      song(3, '찬송 2'),
      song(4, '나무', ['찬송 가사']),
    ]);
    const result = index.search({query: '찬송'});
    expect(result.matches.map(match => match.title)).toEqual([
      '가나다',
      '나무',
      '찬송 2',
      '찬송 10',
    ]);
    expect(result.matches[0]?.match).toEqual({
      kind: 'lyrics',
      line: '첫 찬송 줄',
    });
    expect(result.matches[2]?.match).toEqual({kind: 'title'});
    expect(
      index.search({query: '찬송', limit: 2}).matches.map(match => match.title),
    ).toEqual(['가나다', '나무']);
    expect(result.query).toBe('찬송');
    expect(index.search({query: ''}).matches.map(match => match.title)).toEqual(
      ['가나다', '나무', '찬송 2', '찬송 10'],
    );
  });

  it('repositions a renamed song and orders equal titles by id', async () => {
    const first = song(1, 'Same title');
    const second = song(2, 'Same title');
    const index = await buildSongSearchIndex([second, first]);
    expect(
      index.search({query: ''}).matches.map(match => match.songId),
    ).toEqual([first.id, second.id]);
    index.upsert({...first, title: 'Z title'});
    expect(
      index.search({query: ''}).matches.map(match => match.songId),
    ).toEqual([second.id, first.id]);
    index.upsert({...first, title: 'A title'});
    expect(
      index.search({query: ''}).matches.map(match => match.songId),
    ).toEqual([first.id, second.id]);
  });

  it('pages matching titles and lyrics in the same order as a single search', async () => {
    const index = await buildSongSearchIndex([
      song(1, 'Alpha', ['matching line']),
      song(2, 'Matching title'),
      song(3, 'Zulu', ['matching words']),
      song(4, 'No match'),
    ]);
    const all = index.search({query: 'matching'}).matches;
    expect(index.search({query: 'matching', limit: 2}).matches).toEqual(
      all.slice(0, 2),
    );
    expect(
      index.search({query: 'matching', offset: 2, limit: 2}).matches,
    ).toEqual(all.slice(2));
    expect(index.search({query: 'matching', offset: 10}).matches).toEqual([]);
  });

  it.each(['song', 'refrain', ''])(
    'uses the shared default and maximum for query %j',
    async query => {
      const index = await buildSongSearchIndex(
        Array.from({length: LIBRARY_SEARCH_LIMITS.max + 1}, (_, n) =>
          song(n, `Song ${n}`, ['A shared refrain']),
        ),
      );
      expect(index.search({query}).matches).toHaveLength(
        LIBRARY_SEARCH_LIMITS.default,
      );
      expect(index.search({query, limit: 2}).matches).toHaveLength(2);
      expect(
        index.search({query, limit: LIBRARY_SEARCH_LIMITS.max}).matches,
      ).toHaveLength(LIBRARY_SEARCH_LIMITS.max);
      expect(
        index.search({query, limit: LIBRARY_SEARCH_LIMITS.max + 1}).matches,
      ).toHaveLength(LIBRARY_SEARCH_LIMITS.max);
    },
  );

  it('yields during a 3000-song build and returns consistent results on repeated searches', async () => {
    const titleShuffleFactor = 7919;
    const songs = Array.from({length: 3000}, (_, n) =>
      song(n, `시험 찬양 ${(n * titleShuffleFactor) % 3000}`, [
        `Invented verse ${n}`,
        'A shared refrain',
      ]),
    );
    let complete = false;
    const loading = buildSongSearchIndex(songs).then(index => {
      complete = true;
      return index;
    });
    await setImmediate();
    expect(complete).toBe(false);
    const index = await loading;
    expect(index.size).toBe(3000);
    for (const query of ['ㅅㅎㅊㅇ', 'shared refrain', 'no such text']) {
      const result = index.search({query});
      expect(result.matches.length).toBe(
        query === 'no such text' ? 0 : LIBRARY_SEARCH_LIMITS.default,
      );
      expect(index.search({query})).toEqual(result);
    }
  });
});

it('searches scores and songs independently, including after an update', async () => {
  const first = song(1, 'Shared title', ['Shared lyrics']);
  const score: Song = {
    ...song(2, 'Shared title', ['Shared lyrics']),
    score: true,
  };
  const index = await buildSongSearchIndex([first, score]);
  for (const query of ['', 'Shared title', 'Shared lyrics']) {
    expect(index.search({query}).matches.map(match => match.songId)).toEqual([
      first.id,
    ]);
    expect(
      index.search({query, score: true}).matches.map(match => match.songId),
    ).toEqual([score.id]);
  }
  index.remove(score.id);
  expect(index.search({query: 'Shared', score: true}).matches).toEqual([]);
});

it('keeps the full page of each kind in its own order', async () => {
  const songs = [song(1, 'Shared B'), song(2, 'Shared A'), song(3, 'Shared C')];
  const scores = [3, 1, 2].map(number => ({
    ...song(number + 3, `Shared ${4 - number}`),
    score: true as const,
    hymn: {hymnal: 'new' as const, number},
  }));
  const index = await buildSongSearchIndex([...scores, ...songs]);
  const query = 'Shared';
  const request = {query, limit: 2, offset: 1};
  const mixed = index.search({...request, includeScores: true}).matches;
  expect(mixed.map(match => match.songId)).toEqual([
    songs[0]?.id,
    songs[2]?.id,
    scores[2]?.id,
    scores[0]?.id,
  ]);
  expect(mixed).toEqual([
    ...index.search(request).matches,
    ...index.search({...request, score: true}).matches,
  ]);
  expect(mixed.map(match => match.score)).toEqual([
    undefined,
    undefined,
    true,
    true,
  ]);
});
