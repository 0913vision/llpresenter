import {describe, expect, it} from 'vitest';
import {
  fillShareTemplate,
  fillTemplate,
  formatPassages,
  templateVariables,
  type WorshipSnapshot,
} from '@core/youtube/templates';

const FIRST_SONG = '첫 곡 (새찬송가 495장)';
const PRAISE_ITEMS = [
  {title: '첫 곡', label: '곡', hymn: {hymnal: 'new', number: 495}},
  {title: '두 번째 곡', label: '곡'},
  {title: '안내', label: '광고'},
] satisfies NonNullable<WorshipSnapshot['sections']>['all'];
const LIST_SNAPSHOT: WorshipSnapshot = {
  today: '2026.11.29',
  worship: '주일예배',
  sermonTitle: '설교 A',
  sections: {
    all: [{title: '머리글 앞 곡', label: '곡'}, ...PRAISE_ITEMS],
    byName: new Map([
      ['찬양', PRAISE_ITEMS],
      ['비어 있음', []],
      ['번호', PRAISE_ITEMS],
      ['빈줄', PRAISE_ITEMS],
    ]),
  },
};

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

describe('template list formats', () => {
  it.each([
    ['찬양.*', [FIRST_SONG, '두 번째 곡', '안내']],
    ['찬양.곡.*', [FIRST_SONG, '두 번째 곡']],
    ['*.곡.*', ['머리글 앞 곡', FIRST_SONG, '두 번째 곡']],
    ['*.*', ['머리글 앞 곡', FIRST_SONG, '두 번째 곡', '안내']],
  ])('formats %s in list order with either or both options', (list, rows) => {
    const numbered = rows.map((title, index) => `${index + 1}. ${title}`);
    expect(fillTemplate(`{${list}}`, LIST_SNAPSHOT)).toBe(rows.join('\n'));
    expect(fillTemplate(`{${list}.번호}`, LIST_SNAPSHOT)).toBe(
      numbered.join('\n'),
    );
    expect(fillTemplate(`{${list}.빈줄}`, LIST_SNAPSHOT)).toBe(
      rows.join('\n\n'),
    );
    expect(fillTemplate(`{${list}.번호.빈줄}`, LIST_SNAPSHOT)).toBe(
      numbered.join('\n\n'),
    );
    expect(fillTemplate(`{${list}.빈줄.번호}`, LIST_SNAPSHOT)).toBe(
      numbered.join('\n\n'),
    );
  });

  it('uses format words as modifiers after a list selector', () => {
    expect(fillTemplate('{번호.*.빈줄.번호}', LIST_SNAPSHOT)).toBe(
      `1. ${FIRST_SONG}\n\n2. 두 번째 곡\n\n3. 안내`,
    );
    expect(fillTemplate('{빈줄.*.번호}', LIST_SNAPSHOT)).toBe(
      `1. ${FIRST_SONG}\n2. 두 번째 곡\n3. 안내`,
    );
  });

  it.each([
    '{찬양.곡.1.번호}',
    '{찬양.곡.마지막.빈줄}',
    '{찬양.곡.*.번호.번호}',
    '{찬양.곡.*.빈줄.빈줄}',
    '{찬양.곡.*.번호.빈줄.번호}',
    '{찬양.곡.*.기타}',
    '{찬양.곡.*.번호.기타}',
    '{찬양.곡.*.장}',
    '{찬양.곡.*.번호.제목}',
    '{예배.번호}',
    '{설교 제목.빈줄}',
    '{비어 있음.*}',
    '{비어 있음.*.번호.빈줄}',
    '{찬양.설교.*.번호}',
  ])('leaves %s as written', template => {
    expect(fillTemplate(template, LIST_SNAPSHOT)).toBe(template);
  });
});
