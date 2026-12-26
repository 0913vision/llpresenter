import {describe, expect, expectTypeOf, it} from 'vitest';
import {
  hasCheckColumn,
  hasIconColumn,
  isRunnable,
  menuBlocks,
  menuItemRole,
  menuItems,
  firstRunnable,
  movePointer,
  typeaheadTarget,
  type MenuEntry,
  type MenuItem,
  type MenuAvailability,
} from '@renderer/ui/menus/menuModel';

function item(
  label: string,
  extra: Partial<Omit<MenuItem, 'disabled' | 'title'>> & MenuAvailability = {},
): MenuItem {
  return {
    kind: 'item',
    id: label,
    label,
    ...extra,
  };
}

it('requires a tooltip reason for disabled menu rows, including dynamic flags', () => {
  interface Row {
    kind: 'item';
    id: 'row';
    label: 'Row';
  }
  expectTypeOf<Row & {disabled: true}>().not.toExtend<MenuItem>();
  expectTypeOf<
    Row & {disabled: boolean; title: string | undefined}
  >().not.toExtend<MenuItem>();
  expectTypeOf<Row & {disabled: true; title: string}>().toExtend<MenuItem>();
  expectTypeOf<Row & {disabled: false}>().toExtend<MenuItem>();
});

describe('menuItems', () => {
  it('keeps only the items, in order', () => {
    const entries: MenuEntry[] = [
      {kind: 'group', id: 'g', label: '최근 예배'},
      item('새 예배'),
      {kind: 'separator', id: 's'},
      item('삭제'),
    ];
    expect(menuItems(entries).map(entry => entry.label)).toEqual([
      '새 예배',
      '삭제',
    ]);
  });
});

describe('hasIconColumn', () => {
  it('is needed when any item has an icon, never for a check mark', () => {
    const divider = {kind: 'separator', id: 'divider'} as const;
    expect(hasIconColumn([item('a'), divider, item('b')])).toBe(false);
    expect(
      hasIconColumn([item('a'), divider, item('b', {icon: 'filetext'})]),
    ).toBe(true);
    expect(hasIconColumn([item('a'), item('b', {icon: 'filetext'})])).toBe(
      true,
    );
    expect(hasIconColumn([item('a', {check: 'radio', checked: true})])).toBe(
      false,
    );
  });
});

describe('hasCheckColumn', () => {
  it('keeps the check column when any row can be checked, also an unchecked one', () => {
    expect(hasCheckColumn([item('a'), item('b', {icon: 'filetext'})])).toBe(
      false,
    );
    expect(
      hasCheckColumn([
        item('a'),
        item('b', {check: 'checkbox', checked: false}),
      ]),
    ).toBe(true);
  });
});

describe('isRunnable', () => {
  it('runs an item that is there and not disabled', () => {
    expect(isRunnable(item('a'))).toBe(true);
    expect(isRunnable(undefined)).toBe(false);
    expect(
      isRunnable({
        ...item('a'),
        disabled: true,
        title: '지금은 할 수 없습니다.',
      }),
    ).toBe(false);
  });
});

describe('firstRunnable', () => {
  it('passes over rows that are off, so none shows as chosen when a menu opens', () => {
    const off = item('off', {disabled: true, title: '복사한 항목이 없습니다.'});
    expect(firstRunnable([off, item('on'), item('last')])).toBe(1);
    expect(firstRunnable([off])).toBe(-1);
    expect(firstRunnable([])).toBe(-1);
  });
});

describe('movePointer', () => {
  it('wraps around the ends', () => {
    expect(movePointer(3, 2, 'next')).toBe(0);
    expect(movePointer(3, 0, 'previous')).toBe(2);
  });

  it('starts from the ends when nothing is pointed', () => {
    expect(movePointer(3, -1, 'next')).toBe(0);
    expect(movePointer(3, -1, 'previous')).toBe(2);
  });

  it('goes to the first and last items', () => {
    expect(movePointer(4, 1, 'first')).toBe(0);
    expect(movePointer(4, 1, 'last')).toBe(3);
  });

  it('points to nothing in an empty menu', () => {
    expect(movePointer(0, -1, 'next')).toBe(-1);
  });
});

describe('typeaheadTarget', () => {
  const items = [item('복사'), item('붙여넣기'), item('복제'), item('Save')];

  it('finds the next item that starts with the typed character', () => {
    expect(typeaheadTarget(items, 0, '복')).toBe(2);
    expect(typeaheadTarget(items, 2, '복')).toBe(0);
    expect(typeaheadTarget(items, -1, 's')).toBe(3);
  });

  it('finds nothing when no name matches', () => {
    expect(typeaheadTarget(items, 0, '가')).toBe(-1);
  });
});

describe('menuItemRole', () => {
  it('follows the check kind', () => {
    expect(menuItemRole(item('a'))).toBe('menuitem');
    expect(menuItemRole(item('a', {check: 'radio'}))).toBe('menuitemradio');
    expect(menuItemRole(item('a', {check: 'checkbox'}))).toBe(
      'menuitemcheckbox',
    );
  });
});

describe('menuBlocks', () => {
  it('gives each group name the items up to the next divider', () => {
    const entries: MenuEntry[] = [
      item('새 예배'),
      {kind: 'separator', id: 's1'},
      {kind: 'group', id: 'g', label: '최근 예배'},
      item('주일 예배'),
      item('수요 예배'),
      {kind: 'separator', id: 's2'},
      item('삭제'),
    ];
    expect(
      menuBlocks(entries).map(block =>
        block.kind === 'separator'
          ? '|'
          : `${block.kind === 'group' ? block.label : ''}[${block.items
              .map(entry => entry.label)
              .join(',')}]`,
      ),
    ).toEqual([
      '[새 예배]',
      '|',
      '최근 예배[주일 예배,수요 예배]',
      '|',
      '[삭제]',
    ]);
  });
});
