import {describe, expect, it} from 'vitest';
import {
  fillShareTemplate,
  fillTemplate,
  formatPassages,
  templateVariables,
} from '@core/youtube/templates';

describe('broadcast templates', () => {
  it('offers the variables and leaves an empty template empty', () => {
    expect(templateVariables(undefined)).toEqual([
      '{년}',
      '{월}',
      '{일}',
      '{방송 링크}',
      '{예배}',
      '{설교 제목}',
      '{본문}',
    ]);
    expect(fillTemplate('', {today: '2026.11.29', worship: '주일예배'})).toBe(
      '',
    );
  });
  it.each([
    ['{년}', '2027'],
    ['{월}', '1'],
    ['{일}', '2'],
    ['{월}월 {일}일', '1월 2일'],
    ['{월}/{일}', '1/2'],
    ['{년}.{월}.{일}', '2027.1.2'],
  ])('fills %s using the date captured at fill time', (template, expected) => {
    expect(fillTemplate(template, {today: '2027.01.02'})).toBe(expected);
  });
  it('fills a KakaoTalk message with the supplied link and an unpadded date', () => {
    expect(
      fillShareTemplate(
        '{방송 링크}\n\n{월}월 {일}일 {예배} 링크입니다.\n(유튜브에서 목사님 성함을 검색하셔서 들어오실 수 있습니다.)',
        {
          today: '2026.12.03',
          worship: '주일예배',
          broadcastLink: 'https://youtu.be/broadcast',
        },
      ),
    ).toBe(
      'https://youtu.be/broadcast\n\n12월 3일 주일예배 링크입니다.\n(유튜브에서 목사님 성함을 검색하셔서 들어오실 수 있습니다.)',
    );
  });
  it('fills a blank message with the supplied link alone', () => {
    const broadcastLink = 'https://www.youtube.com/watch?v=broadcast';
    const snapshot = {today: '2027.01.02', broadcastLink};
    expect(fillShareTemplate('', snapshot)).toBe(broadcastLink);
    expect(fillShareTemplate(' \n', snapshot)).toBe(broadcastLink);
  });
  it.each(['', '2027.13.02'])(
    'keeps date variables visible for an unavailable date (%j)',
    today => {
      expect(fillTemplate('{방송 링크}[{년}.{월}.{일}]', {today})).toBe(
        '[{년}.{월}.{일}]',
      );
    },
  );
  it('joins consecutive passages by book and chapter', () => {
    expect(
      formatPassages([
        {book: '요한복음', chapter: 3, verseStart: 16, verseEnd: 18},
        {book: '요한복음', chapter: 3, verseStart: 20, verseEnd: 20},
        {book: '요한복음', chapter: 4, verseStart: 1, verseEnd: ''},
        {book: '창세기', chapter: 1, verseStart: 1, verseEnd: 2},
      ]),
    ).toBe('요한복음 3:16~18, 20, 4:1, 창세기 1:1~2');
  });

  it('formats cross-chapter ranges and whole chapters', () => {
    expect(
      formatPassages([
        {
          book: '요한복음',
          chapter: 3,
          verseStart: 16,
          endChapter: 4,
          verseEnd: 2,
        },
        {book: '요한복음', chapter: 4, verseStart: 5, verseEnd: 5},
        {book: '요한복음', chapter: 6, verseStart: '', verseEnd: ''},
      ]),
    ).toBe('요한복음 3:16~4:2, 5, 6장');
  });

  it('leaves missing and removed variables visible beside populated variables', () => {
    expect(
      fillTemplate(
        '{예배} {설교 제목}\n{찬양 목록}\n{마지막 찬양}\n{날짜} {월 일}',
        {
          today: '2026.11.29',
          worship: '주일예배',
        },
      ),
    ).toBe('주일예배 {설교 제목}\n{찬양 목록}\n{마지막 찬양}\n{날짜} {월 일}');
  });
});
