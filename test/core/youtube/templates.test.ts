import {describe, expect, it} from 'vitest';
import {
  fillShareTemplate,
  fillTemplate,
  formatPassages,
  TEMPLATE_VARIABLES,
} from '@core/youtube/templates';

describe('broadcast templates', () => {
  it('offers the variables and leaves an empty template empty', () => {
    expect(TEMPLATE_VARIABLES).toEqual([
      '{날짜}',
      '{월 일}',
      '{방송 링크}',
      '{예배}',
      '{설교 제목}',
      '{본문}',
      '{찬양 목록}',
      '{마지막 찬양}',
    ]);
    expect(fillTemplate('', {today: '2026.11.29', worship: '주일예배'})).toBe(
      '',
    );
  });
  it('fills the date captured at fill time for a reused service', () => {
    expect(
      fillTemplate('{날짜} {예배}', {today: '2026.12.06', worship: '주일예배'}),
    ).toBe('2026.12.06 주일예배');
  });
  it('fills a KakaoTalk message with the supplied link and an unpadded date', () => {
    expect(
      fillShareTemplate(
        '{방송 링크}\n\n{월 일} {예배} 링크입니다.\n(유튜브에서 목사님 성함을 검색하셔서 들어오실 수 있습니다.)',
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
    expect(fillTemplate('{월 일}', snapshot)).toBe('1월 2일');
  });
  it('leaves the link empty without a broadcast and preserves an unavailable date variable', () => {
    expect(fillTemplate('{방송 링크}[{월 일}]', {today: ''})).toBe('[{월 일}]');
  });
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

  it('leaves missing variables visible and numbers hymns', () => {
    expect(
      fillTemplate('{예배} {설교 제목}\n{찬양 목록}', {
        today: '2026.11.29',
        worship: '주일예배',
        songs: [{title: '찬양', hymnNumber: 10}, {title: '노래'}],
      }),
    ).toBe('주일예배 {설교 제목}\n1. 찬양 (새찬송가 10장)\n\n2. 노래');
  });
});
