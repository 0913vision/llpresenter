import {expect, it} from 'vitest';
import {
  createServiceItemId,
  createSlideId,
  createSongId,
  createThemeId,
  LIVE_BIBLE_ID,
} from '@core/schema/common/ids';
import type {ServiceItem} from '@core/schema/services/service';
import {fillTemplate, templateVariables, worshipSections} from '@core/youtube';

it('lists distinct section songs in order and indexes song items only', () => {
  const sections = worshipSections(
    serviceOrder([
      '구역 앞 곡',
      {kind: 'header', name: '  말씀 후  '},
      {kind: 'sermon'},
      {kind: 'song', name: '첫 곡', hymnNumber: 10},
      {kind: 'bible'},
      '둘째 곡',
      '첫 곡',
      {kind: 'header', name: '다음'},
      '다음 구역 곡',
    ]),
  );
  const snapshot = {today: '2026.12.06', sections};

  expect(fillTemplate('{ 말씀 후 .*}', snapshot)).toBe(
    '1. 첫 곡 (새찬송가 10장)\n\n2. 둘째 곡',
  );
  expect(
    fillTemplate('{말씀 후.0} / {말씀 후.1} / {말씀 후.2}', snapshot),
  ).toBe('첫 곡 (새찬송가 10장) / 둘째 곡 / 첫 곡');
  expect(templateVariables(sections).slice(-4)).toEqual([
    '{말씀 후.*}',
    '{말씀 후.0}',
    '{다음.*}',
    '{다음.0}',
  ]);
});

it('uses the first matching header and leaves missing and invalid tokens visible', () => {
  const sections = worshipSections(
    serviceOrder([
      {kind: 'header', name: '찬양'},
      '첫 곡',
      {kind: 'header', name: '찬양 '},
      '둘째 곡',
      {kind: 'header', name: '빈 구역'},
      {kind: 'bible'},
      {kind: 'header', name: '파트.2'},
      '셋째 곡',
    ]),
  );
  const snapshot = {today: '2026.12.06', sections};
  expect(fillTemplate('{찬양.*} / {파트.2.0}', snapshot)).toBe(
    '1. 첫 곡 / 셋째 곡',
  );
  const missing =
    '{다른 구역.*} {찬양.1} {찬양.-1} {찬양.1e0} {빈 구역.*} {빈 구역.0}';
  expect(fillTemplate(missing, snapshot)).toBe(missing);
  expect(
    templateVariables(sections).filter(variable => variable.includes('.')),
  ).toEqual(['{찬양.*}', '{찬양.0}', '{파트.2.*}', '{파트.2.0}']);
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
