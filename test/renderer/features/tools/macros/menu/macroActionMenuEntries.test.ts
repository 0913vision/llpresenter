import {settingsDocument} from '@fixtures/core/settingsDocument';
import {expect, it, vi} from 'vitest';
import {hasSubmenu, menuItems} from '@renderer/ui/menus/menuModel';
import {
  macroActionEntries,
  macroActionName,
} from '@renderer/features/tools/macros/menu/macroActionMenuEntries';
import {MACRO_ACTIONS} from '@renderer/features/tools/macros/actions/macroActionCatalog';
import type {MacroMenuHandlers} from '@renderer/features/tools/macros/menu/macroMenuEntries';
import {mockHandlers} from '@fixtures/renderer/features/tools/macroMenuTesting';

it('offers 매크로 targets, no 테마 바꾸기, and marks an action of an unknown kind as unsupported', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const doc = settingsDocument('macros', {
    macros: [
      {
        id: '00000000-0000-4000-8000-000000000020',
        name: '예배 시작',
        color: 'teal',
        icon: 'macro',
        actions: [
          {kind: 'camera', input: 2},
          {kind: 'clearLayer', layer: 'slide'},
        ],
      },
    ],
    collections: [],
  });
  if (doc.name !== 'macros') throw new Error('Invalid fixture');
  const item = doc.value.macros[0];
  if (!item) throw new Error('Missing macro fixture');
  const handlers = mockHandlers();
  const rows = menuItems(
    macroActionEntries(
      {
        item,
        locked: false,
        targets: {macro: [{id, name: 'Macro'}]},
      },
      handlers,
    ),
  );
  expect(rows.find(row => row.id === 'edit-0')).toMatchObject({
    label: '동작 편집: 알 수 없는 동작',
    disabled: true,
    title: '이 동작은 현재 버전에서 지원하지 않습니다.',
    loadSubmenu: undefined,
  });
  const lockedRows = menuItems(
    macroActionEntries({item, locked: true, targets: undefined}, handlers),
  );
  expect(lockedRows.find(row => row.id === 'edit-0')).toMatchObject({
    disabled: true,
    title: '이 동작은 현재 버전에서 지원하지 않습니다.',
  });
  const remove = menuItems(
    rows.find(row => row.id === 'remove-actions')?.submenu ?? [],
  ).find(row => row.id === 'remove-0');
  expect(remove?.label).toBe('알 수 없는 동작');
  expect(remove?.disabled).not.toBe(true);
  remove?.onSelect?.();
  expect(handlers.removeAction).toHaveBeenCalledExactlyOnceWith(0);
  const add = menuItems(
    rows.find(row => row.id === 'add-action')?.submenu ?? [],
  );
  menuItems(
    add.find(row => row.id === 'macro')?.loadSubmenu?.() ?? [],
  )[0]?.onSelect?.();
  expect(handlers.chooseAction).toHaveBeenCalledWith(
    expect.objectContaining({kind: 'macro', target: id}),
  );
  expect(add.find(row => row.id === 'theme')).toBeUndefined();
});

it('defers large target lists until the chosen action or kind opens', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const document = settingsDocument('macros', {
    macros: [
      {
        id,
        name: '예배',
        color: 'teal',
        icon: 'macro',
        actions: Array.from({length: 256}, () => ({kind: 'media', media: id})),
      },
    ],
    collections: [],
  });
  if (document.name !== 'macros') throw new Error('Invalid fixture');
  const item = document.value.macros[0];
  if (!item) throw new Error('Missing macro');
  let namesRead = 0;
  const targets = Array.from({length: 10_000}, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    get name() {
      namesRead++;
      return `미디어 ${index + 1}`;
    },
  }));
  const chooseAction = vi.fn<MacroMenuHandlers['chooseAction']>();
  const handlers: MacroMenuHandlers = {
    ...mockHandlers(),
    chooseAction,
  };
  const rows = menuItems(
    macroActionEntries(
      {
        item,
        locked: false,
        targets: {media: targets},
      },
      handlers,
    ),
  );
  const edits = rows.filter(row => row.id.startsWith('edit-'));
  expect(edits).toHaveLength(256);
  expect(namesRead).toBeLessThan(1000);
  const choices = menuItems(edits[0]?.loadSubmenu?.() ?? []);
  expect(choices).toHaveLength(10_001);
  expect(namesRead).toBeLessThan(11_000);
  choices[1]?.onSelect?.();
  expect(chooseAction).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({kind: 'media', target: targets[1]?.id}),
    0,
  );
  const add = rows.find(row => row.id === 'add-action');
  const placeholders = menuItems(add?.submenu ?? []).filter(row =>
    [
      'slide-destination',
      'communication',
      'audio-input',
      'video-input',
      'capture',
    ].includes(row.id),
  );
  expect(placeholders).toHaveLength(5);
  for (const placeholder of placeholders) {
    expect(placeholder.disabled).toBe(true);
    expect(hasSubmenu(placeholder)).toBe(true);
  }
  const media = menuItems(add?.submenu ?? []).find(row => row.id === 'media');
  expect(menuItems(media?.loadSubmenu?.() ?? [])).toHaveLength(10_000);
  expect(namesRead).toBeLessThan(21_000);
});

it('names an action by its target, its audio operation, or its kind', () => {
  const prop = '00000000-0000-4000-8000-000000000001';
  const doc = settingsDocument('macros', {
    macros: [
      {
        id: '00000000-0000-4000-8000-000000000020',
        name: '예배 시작',
        color: 'teal',
        icon: 'macro',
        actions: [
          {kind: 'prop', prop},
          {kind: 'clearLayer', layer: 'slide'},
          {kind: 'audio', operation: 'stop'},
          {kind: 'audio', operation: 'fadeOut'},
          {kind: 'camera', input: 2},
        ],
      },
    ],
    collections: [],
  });
  if (doc.name !== 'macros') throw new Error('Invalid fixture');
  const actions = doc.value.macros[0]?.actions ?? [];
  const targets = {
    prop: [{id: prop, name: '찬양'}],
    clearLayer: [{id: 'slide', name: '슬라이드'}],
  };

  expect(actions.map(action => macroActionName(action, targets))).toEqual([
    '찬양',
    '슬라이드 지우기',
    '오디오 정지',
    '오디오 페이드 아웃',
    '알 수 없는 동작',
  ]);
  const [first] = actions;
  if (first === undefined) throw new Error('Missing action');
  expect(macroActionName(first, undefined)).toBe(MACRO_ACTIONS.prop.label);
});
