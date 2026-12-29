import {settingsDocument} from '@fixtures/core/settingsDocument';
import {expect, it} from 'vitest';
import {menuItems} from '@renderer/ui/menus/menuModel';
import {
  macroMenuEntries,
  type MacroMenuInput,
} from '@renderer/features/tools/macros/menu/macroMenuEntries';
import {MACRO_FILE_LIMITS} from '@core/schema/tools/macros';
import {mockHandlers} from '@fixtures/renderer/features/tools/macroMenuTesting';

it('explains macro locks, collection membership, caps, and unavailable action choices', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const document = settingsDocument('macros', {
    macros: [
      {
        id,
        name: '매크로',
        color: 'teal',
        icon: 'macro',
        actions: [{kind: 'macro', macro: id}],
      },
    ],
    collections: [{id, name: '모음', macroIds: [id]}],
  });
  if (document.name !== 'macros') throw new Error('Invalid fixture');
  const item = document.value.macros[0];
  const collection = document.value.collections[0];
  if (!item || !collection) throw new Error('Missing fixture');
  const input: MacroMenuInput = {
    item,
    collections: [collection],
    shown: collection.id,
    macroCount: 1,
    locked: false,
    targets: undefined,
  };
  const rows = (changes: Partial<MacroMenuInput> = {}) =>
    menuItems(macroMenuEntries({...input, ...changes}, mockHandlers()));
  expect(
    ['edit-macro', 'rename', 'color', 'icon', 'startup'].map(
      id => rows().find(row => row.id === id)?.label,
    ),
  ).toEqual([
    '수정…',
    '이름 바꾸기…',
    '색 바꾸기…',
    '아이콘 바꾸기…',
    '시작할 때 실행',
  ]);
  const addTo = rows().find(row => row.id === 'add-to');
  expect(menuItems(addTo?.submenu ?? []).map(row => row.label)).toEqual([
    '모음',
    '새 모음…',
  ]);
  const locked = rows({locked: true, lockReason: '저장 중'});
  const readOnly = rows({locked: true});
  for (const id of [
    'add-to',
    'move-to',
    'rename',
    'color',
    'icon',
    'startup',
    'add-action',
    'edit-0',
    'remove-0',
    'duplicate',
    'delete',
  ]) {
    expect(locked.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '저장 중',
    });
    expect(readOnly.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '지금은 설정을 바꿀 수 없습니다.',
    });
  }
  const kinds = menuItems(
    rows().find(row => row.id === 'add-action')?.submenu ?? [],
  );
  expect(kinds.find(row => row.id === 'prop')?.title).toBe('대상 불러오는 중');
  const empty = menuItems(
    rows({targets: {prop: []}}).find(row => row.id === 'add-action')?.submenu ??
      [],
  );
  expect(empty.find(row => row.id === 'prop')?.title).toBe(
    '선택할 대상이 없습니다.',
  );
  const full = menuItems(
    rows({
      item: {
        ...item,
        actions: Array.from({length: MACRO_FILE_LIMITS.actions}, () => ({
          kind: 'clearAll',
        })),
      },
    }).find(row => row.id === 'add-action')?.submenu ?? [],
  );
  for (const id of ['clear', 'prop']) {
    expect(full.find(row => row.id === id)?.title).toBe(
      '동작은 256개까지 추가할 수 있습니다.',
    );
  }
  expect(
    rows({macroCount: MACRO_FILE_LIMITS.macros}).find(
      row => row.id === 'duplicate',
    )?.title,
  ).toBe('매크로는 1000개까지 추가할 수 있습니다.');
  const collections = menuItems(
    rows({
      collections: Array.from(
        {length: MACRO_FILE_LIMITS.collections},
        () => collection,
      ),
    }).find(row => row.id === 'add-to')?.submenu ?? [],
  );
  expect(collections[0]?.title).toBe('현재 포함된 모음');
  expect(collections.at(-1)?.title).toBe(
    '모음은 200개까지 추가할 수 있습니다.',
  );
  const unknown = settingsDocument('macros', {
    macros: [{...item, actions: [{kind: 'futureAction'}]}],
    collections: [],
  });
  if (unknown.name !== 'macros' || !unknown.value.macros[0]) {
    throw new Error('Invalid unknown action fixture');
  }
  const commands = rows({item: unknown.value.macros[0]});
  expect(commands.find(row => row.id === 'edit-0')).toBeUndefined();
  expect(commands.find(row => row.id === 'remove-0')).toBeDefined();
});
