import {expect, it} from 'vitest';
import {menuItems} from '@renderer/ui/menus/menuModel';
import {
  messageMenuEntries,
  namedToolMenuEntries,
  propMenuEntries,
  quickItemMenuEntries,
  toolMenuReason,
} from '@renderer/features/tools/toolMenuEntries';

it('marks dialog commands across tool menus and leaves immediate actions plain', () => {
  const noop = () => undefined;
  const actions = {
    rename: noop,
    duplicate: noop,
    duplicateReason: undefined,
    remove: noop,
    reason: undefined,
  };
  for (const entries of [
    namedToolMenuEntries({...actions, edit: noop}),
    propMenuEntries({...actions, edit: noop}),
    quickItemMenuEntries({
      ...actions,
      edit: {onSelect: noop, reason: undefined},
    }),
  ]) {
    expect(menuItems(entries).map(row => row.label)).toEqual([
      '수정…',
      '복제',
      '이름 바꾸기…',
      '삭제',
    ]);
  }
});

it('keeps locked commands visible with a reason', () => {
  const noop = () => undefined;
  const copy = {duplicate: noop, duplicateReason: undefined};
  const reason = toolMenuReason(true, true);
  const menus = [
    propMenuEntries({...copy, edit: noop, rename: noop, remove: noop, reason}),
    messageMenuEntries({
      ...copy,
      edit: noop,
      remove: noop,
      reason,
    }),
    namedToolMenuEntries({...copy, rename: noop, remove: noop, reason}),
    quickItemMenuEntries({...copy, rename: noop, remove: noop, reason}),
  ];
  for (const entries of menus) {
    for (const item of menuItems(entries)) {
      expect(item.disabled).toBe(true);
      expect(item.title).toBe('저장 중');
    }
  }
  expect(toolMenuReason(true)).toBe('지금은 설정을 바꿀 수 없습니다.');
  expect(toolMenuReason(false, false)).toBeUndefined();
});

it('turns 복제 on, and gives a full list its own reason after the lock reason', () => {
  const noop = () => undefined;
  const copyOf = (entries: ReturnType<typeof messageMenuEntries>) =>
    menuItems(entries).find(item => item.id === 'duplicate');
  const menus = [
    (duplicateReason: string | undefined, reason?: string) =>
      propMenuEntries({
        edit: noop,
        rename: noop,
        duplicate: noop,
        duplicateReason,
        remove: noop,
        reason,
      }),
    (duplicateReason: string | undefined, reason?: string) =>
      namedToolMenuEntries({
        rename: noop,
        duplicate: noop,
        duplicateReason,
        remove: noop,
        reason,
      }),
    (duplicateReason: string | undefined, reason?: string) =>
      quickItemMenuEntries({
        rename: noop,
        duplicate: noop,
        duplicateReason,
        remove: noop,
        reason,
      }),
  ];
  for (const menu of menus) {
    expect(copyOf(menu(undefined))).toMatchObject({disabled: false});
    expect(copyOf(menu('목록이 가득 찼습니다'))).toMatchObject({
      disabled: true,
      title: '목록이 가득 찼습니다',
    });
    expect(copyOf(menu('목록이 가득 찼습니다', '저장 중'))).toMatchObject({
      disabled: true,
      title: '저장 중',
    });
  }
});
