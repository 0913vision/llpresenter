import {expect, it} from 'vitest';
import {
  createMediaId,
  createServiceItemId,
  createSlideId,
  createSongId,
  createThemeId,
  DEFAULT_BIBLE_ID,
} from '@core/schema/common/ids';
import type {SlidePurpose} from '@core/schema/screens/theme';
import type {ServiceItem} from '@core/schema/services/service';
import type {Hymn} from '@core/schema/songs/hymn';
import {itemTitle} from '@core/slides';
import {BUILT_IN_THEME_IDS, themeOf} from '@core/theme';
import {fillTemplate, templateVariables, worshipSections} from '@core/youtube';

const TODAY = '2026.12.06';

function sectionsFor(rows: readonly OrderRow[]) {
  return worshipSections(serviceOrder(rows), {
    itemTitle,
    slidePurpose: slide => themeOf(null, slide.theme)?.purpose,
  });
}

it('counts title cards in section positions and filters by kind before selecting', () => {
  const sections = sectionsFor([
    {kind: 'header', name: '말씀'},
    {kind: 'sermon', name: '저장된 이름'},
    {kind: 'bible', name: '저장된 본문 이름'},
    {kind: 'header', name: '찬양'},
    {kind: 'blank', name: '찬양', purpose: 'title'},
    {kind: 'song', name: '첫 곡', hymn: {hymnal: 'new', number: 10}},
    '둘째 곡',
    '둘째 곡',
  ]);
  const snapshot = {today: TODAY, sections};

  expect(fillTemplate('{찬양.1} / {찬양.2} / {찬양.곡.1}', snapshot)).toBe(
    '찬양 / 첫 곡 (새찬송가 10장) / 첫 곡 (새찬송가 10장)',
  );
  expect(fillTemplate('{찬양.*}', snapshot)).toBe(
    '찬양\n첫 곡 (새찬송가 10장)\n둘째 곡\n둘째 곡',
  );
  expect(fillTemplate('{찬양.곡.*}', snapshot)).toBe(
    '첫 곡 (새찬송가 10장)\n둘째 곡\n둘째 곡',
  );
  expect(fillTemplate('1. {찬양.곡.1}\n2. {찬양.곡.2}', snapshot)).toBe(
    '1. 첫 곡 (새찬송가 10장)\n2. 둘째 곡',
  );
  expect(
    fillTemplate('{말씀.설교.1} / {말씀.성경 구절.마지막}', snapshot),
  ).toBe('설교 슬라이드 제목 / 요한복음 3:16');
  expect(
    templateVariables(sections).filter(variable => variable.includes('.')),
  ).toEqual([
    '{말씀.1}',
    '{말씀.*}',
    '{말씀.마지막}',
    '{말씀.설교.1}',
    '{말씀.설교.*}',
    '{말씀.설교.마지막}',
    '{말씀.성경 구절.1}',
    '{말씀.성경 구절.*}',
    '{말씀.성경 구절.마지막}',
    '{찬양.1}',
    '{찬양.*}',
    '{찬양.마지막}',
    '{찬양.타이틀.1}',
    '{찬양.타이틀.*}',
    '{찬양.타이틀.마지막}',
    '{찬양.곡.1}',
    '{찬양.곡.*}',
    '{찬양.곡.마지막}',
    '{찬양.곡.1.장}',
    '{찬양.곡.1.제목}',
  ]);
});

it('offers whole-order examples when only unnamed or unusable sections have items', () => {
  const sections = sectionsFor([
    '첫 곡',
    {kind: 'header', name: '{구역}'},
    '마지막 곡',
  ]);
  const variables = templateVariables(sections);
  expect(variables).toContain('{*.1}');
  expect(variables).toContain('{*.곡.마지막}');
  expect(variables).not.toContain('{{구역}.1}');
  expect(fillTemplate('{*.곡.마지막}', {today: TODAY, sections})).toBe(
    '마지막 곡',
  );
});

it('fills hymn properties of individual rows and preserves unresolved selectors', () => {
  const sections = sectionsFor([
    {kind: 'header', name: '찬양'},
    {kind: 'blank', name: '시작', purpose: 'title'},
    {kind: 'song', name: '첫 곡', hymn: {hymnal: 'new', number: 91}},
    {kind: 'unknown', name: '지원하지 않는 항목'},
    '일반 곡',
    {
      kind: 'song',
      name: '통일찬송가 6장 마지막 곡',
      hymn: {hymnal: 'unified', number: 6},
    },
  ]);
  const snapshot = {today: TODAY, sections};
  expect(
    fillTemplate('새찬송가 {찬양.곡.1.장}장 {찬양.2.제목}', snapshot),
  ).toBe('새찬송가 91장 첫 곡');
  expect(
    fillTemplate(
      '{찬양.곡.마지막.제목} / {찬양.마지막.장} / {찬양.마지막.제목}',
      snapshot,
    ),
  ).toBe('마지막 곡 / 6 / 마지막 곡');
  expect(fillTemplate('{찬양.마지막} / {찬양.곡.마지막}', snapshot)).toBe(
    '마지막 곡 (통일찬송가 6장) / 마지막 곡 (통일찬송가 6장)',
  );
  expect(fillTemplate('{*.곡.*}', snapshot)).toBe(
    '첫 곡 (새찬송가 91장)\n일반 곡\n마지막 곡 (통일찬송가 6장)',
  );
  expect(fillTemplate('{*.*}', snapshot)).toBe(
    '시작\n첫 곡 (새찬송가 91장)\n지원하지 않는 항목\n일반 곡\n마지막 곡 (통일찬송가 6장)',
  );
  expect(
    fillTemplate(
      '[{찬양.1.장}/{찬양.타이틀.1.제목}] [{찬양.곡.2.장}/{찬양.곡.2.제목}]',
      snapshot,
    ),
  ).toBe('[/시작] [/일반 곡]');
  const unresolved =
    '{찬양.곡.4.제목} {찬양.곡.*.장} {찬양.3.장} {찬양.3.제목} {찬양.곡.1.찬송가} {찬양.곡.1.번호}';
  expect(fillTemplate(unresolved, snapshot)).toBe(unresolved);
});

it('uses the whole service for star scope and supports the last item', () => {
  const sections = sectionsFor([
    '구역 앞 곡',
    {kind: 'header', name: '찬양'},
    '첫 곡',
    {kind: 'header', name: '찬양 '},
    '둘째 곡',
    {kind: 'header', name: '다음'},
    {kind: 'sermon', name: '저장된 이름'},
    '마지막 곡',
    {kind: 'blank', name: '마치는 카드', purpose: 'title'},
  ]);
  const snapshot = {today: TODAY, sections};

  expect(fillTemplate('{*.곡.*}', snapshot)).toBe(
    '구역 앞 곡\n첫 곡\n둘째 곡\n마지막 곡',
  );
  expect(fillTemplate('{*.1} / {*.설교.1} / {*.마지막}', snapshot)).toBe(
    '구역 앞 곡 / 설교 슬라이드 제목 / 마치는 카드',
  );
  expect(fillTemplate('{다음.곡.마지막} / {찬양.마지막}', snapshot)).toBe(
    '마지막 곡 / 첫 곡',
  );
  expect(fillTemplate('{*.*}', snapshot)).toBe(
    '구역 앞 곡\n첫 곡\n둘째 곡\n설교 슬라이드 제목\n마지막 곡\n마치는 카드',
  );
});

it('uses a valid name prefix for a hymn without stored metadata', () => {
  const sections = sectionsFor([
    {kind: 'header', name: '찬양'},
    {kind: 'song', name: '새찬송가 149장 주 달려 죽은 십자가'},
    '통일찬송가 559장 범위 밖',
    {
      kind: 'song',
      name: '새찬송가 149장 다른 곡',
      hymn: {hymnal: 'unified', number: 6},
    },
    {kind: 'notice', name: '새찬송가 149장 안내'},
  ]);
  const snapshot = {today: TODAY, sections};

  expect(fillTemplate('{찬양.*}', snapshot)).toBe(
    '주 달려 죽은 십자가 (새찬송가 149장)\n통일찬송가 559장 범위 밖\n새찬송가 149장 다른 곡 (통일찬송가 6장)\n새찬송가 149장 안내',
  );
  expect(
    fillTemplate(
      '{찬양.1.장}/{찬양.1.제목} [{찬양.2.장}/{찬양.2.제목}] {찬양.3.장}',
      snapshot,
    ),
  ).toBe('149/주 달려 죽은 십자가 [/통일찬송가 559장 범위 밖] 6');
});

it('uses palette names for both liturgies and all four blank-item purposes', () => {
  const sections = sectionsFor([
    {kind: 'header', name: '요소'},
    {kind: 'blank', name: '시작', purpose: 'preparation'},
    {kind: 'blank', name: '순서', purpose: 'title'},
    {kind: 'blank', name: '간격', purpose: 'blank'},
    {kind: 'blank', name: '끝', purpose: 'standby'},
    {kind: 'blank', name: '이전 타이틀', titleText: '화면에 보이는 제목'},
    {kind: 'blank', name: '슬라이드 없음'},
    {kind: 'blank', name: ''},
    {kind: 'liturgy', name: '신앙 고백', liturgy: 'creed'},
    {kind: 'liturgy', name: '기도문', liturgy: 'prayer'},
    {kind: 'notice', name: '새 소식'},
    {kind: 'media', name: '영상'},
  ]);
  const snapshot = {today: TODAY, sections};
  const variables = [
    '{요소.예배 준비.1}',
    '{요소.타이틀.1}',
    '{요소.빈 슬라이드.1}',
    '{요소.대기 화면.1}',
    '{요소.타이틀.2}',
    '{요소.빈 슬라이드.2}',
    '{요소.사도신경.1}',
    '{요소.주기도문.1}',
    '{요소.광고.1}',
    '{요소.미디어.1}',
  ];
  expect(fillTemplate(variables.join(' / '), snapshot)).toBe(
    '시작 / 순서 / 간격 / 끝 / 이전 타이틀 / 슬라이드 없음 / 신앙 고백 / 기도문 / 새 소식 / 영상',
  );
  expect(fillTemplate('[{요소.빈 슬라이드.3}]', snapshot)).toBe('[]');
});

it('preserves invalid and missing variables and supports literal dotted section names', () => {
  const sections = sectionsFor([
    {kind: 'header', name: ' 찬양 '},
    '첫 곡',
    {kind: 'header', name: '빈 구역'},
    {kind: 'header', name: '파트.2'},
    {kind: 'unknown', name: '지원하지 않는 항목'},
    '둘째 곡',
  ]);
  const snapshot = {today: TODAY, sections};
  expect(
    fillTemplate('{ 찬양 .1} / {파트.2.1} / {파트.2.곡.*}', snapshot),
  ).toBe('첫 곡 / 지원하지 않는 항목 / 둘째 곡');
  const missing = [
    '{없는 구역.*}',
    '{찬양.없는 종류.1}',
    '{찬양.설교.*}',
    '{찬양.곡.2}',
    '{찬양.0}',
    '{찬양.-1}',
    '{찬양.1e0}',
    '{빈 구역.*}',
    '{빈 구역.마지막}',
    '{*.없는 종류.*}',
  ].join(' ');
  expect(fillTemplate(missing, snapshot)).toBe(missing);
  expect(templateVariables(sections)).not.toContain('{빈 구역.*}');
});

it('gives typed selectors precedence when a dotted name matches the same token', () => {
  const sections = sectionsFor([
    {kind: 'header', name: '찬양'},
    '첫 곡',
    {kind: 'header', name: '찬양.곡'},
    '둘째 곡',
  ]);
  const snapshot = {today: TODAY, sections};
  expect(fillTemplate('{찬양.곡.*} / {찬양.곡.곡.1}', snapshot)).toBe(
    '첫 곡 / 둘째 곡',
  );
  expect(
    templateVariables(sections).filter(variable => variable === '{찬양.곡.*}'),
  ).toHaveLength(1);
});

type OrderRow =
  | string
  | {
      kind: 'header' | 'bible' | 'sermon' | 'notice' | 'media' | 'unknown';
      name: string;
    }
  | {kind: 'blank'; name: string; purpose?: SlidePurpose; titleText?: string}
  | {kind: 'liturgy'; name: string; liturgy: 'creed' | 'prayer'}
  | {kind: 'song'; name: string; hymn?: Hymn};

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
      case 'unknown':
        return {id, kind: row.kind, name: row.name};
      case 'blank':
        return {
          id,
          kind: row.kind,
          name: row.name,
          slides:
            row.purpose === undefined && row.titleText === undefined
              ? []
              : [
                  {
                    id: createSlideId(uuid),
                    theme:
                      row.purpose === undefined
                        ? createThemeId(uuid)
                        : BUILT_IN_THEME_IDS[row.purpose],
                    texts:
                      row.titleText === undefined ? {} : {제목: row.titleText},
                  },
                ],
        };
      case 'notice':
        return {id, kind: row.kind, name: row.name, slides: []};
      case 'liturgy':
        return {
          id,
          kind: row.kind,
          name: row.name,
          slides: [],
          liturgy: row.liturgy,
          translation: 'new',
        };
      case 'media':
        return {
          id,
          kind: row.kind,
          name: row.name,
          slides: [],
          media: createMediaId(uuid),
        };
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
              ...(row.hymn === undefined
                ? {texts: {가사: '첫 절 가사'}}
                : {texts: {}, hymn: row.hymn}),
            },
          ],
        };
      case 'bible':
      case 'sermon':
        return {
          id,
          kind: row.kind,
          name: row.name,
          slides:
            row.kind === 'sermon'
              ? [
                  {
                    id: createSlideId(uuid),
                    theme: createThemeId(uuid),
                    texts: {제목: '설교 슬라이드\n제목'},
                  },
                ]
              : [],
          passage: {
            translation: DEFAULT_BIBLE_ID,
            ref: '요한복음 3:16',
            verseNumbers: false,
            translationName: false,
          },
        };
    }
  });
}
