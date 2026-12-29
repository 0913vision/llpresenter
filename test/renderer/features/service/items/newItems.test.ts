import {beforeEach, expect, it} from 'vitest';
import {useThemes} from '@renderer/platform/documents/themes';
import {
  isPaletteKey,
  NEW_SECTION_NAME,
  newPaletteItem,
  ORDER_ELEMENTS,
  ownTitleKey,
} from '@renderer/features/service/items/newItems';
import {themes, themeScreens} from '@fixtures/core/themeOutput';

const OWN = {
  id: '00000000-0000-4000-8000-000000000701',
  name: '예배의 부름',
  english: 'Call to Worship',
};

beforeEach(() => {
  useThemes.setState({
    themes: {...themes(), titles: [OWN]},
    screens: themeScreens,
  });
});

it('knows the keys the palette offers', () => {
  expect(ORDER_ELEMENTS.map(element => element.label)).toEqual([
    '예배 준비',
    '사도신경',
    '주기도문',
    '설교…',
    '성경 구절…',
    '광고',
    '빈 슬라이드',
    '구역',
    '대기 화면',
  ]);
  for (const element of ORDER_ELEMENTS) {
    expect(isPaletteKey(element.id)).toBe(true);
  }
  expect(isPaletteKey('card:축도')).toBe(false);
  expect(isPaletteKey(ownTitleKey(OWN.id))).toBe(true);
  expect(isPaletteKey('song:anything')).toBe(false);
});

it('makes a new item for each element of the palette, each with its own id', () => {
  const kinds = Object.fromEntries(
    ORDER_ELEMENTS.filter(({id}) => id !== 'sermon' && id !== 'bible').map(
      ({id}) => [id, newPaletteItem(id)?.kind],
    ),
  );
  expect(kinds).toEqual({
    standby: 'blank',
    creed: 'liturgy',
    prayer: 'liturgy',
    ad: 'notice',
    blank: 'blank',
    header: 'header',
    'waiting-screen': 'blank',
  });
  expect(newPaletteItem('header')).toMatchObject({name: NEW_SECTION_NAME});
  expect(newPaletteItem('blank')?.id).not.toBe(newPaletteItem('blank')?.id);
});

it('makes a title item from a saved card and rejects unknown card keys', () => {
  expect(newPaletteItem(ownTitleKey(OWN.id))).toMatchObject({
    name: '예배의 부름',
  });
  expect(newPaletteItem('card:축도')).toBeNull();
  expect(newPaletteItem(ownTitleKey('gone'))).toBeNull();
  expect(newPaletteItem('sermon')).toBeNull();
});
