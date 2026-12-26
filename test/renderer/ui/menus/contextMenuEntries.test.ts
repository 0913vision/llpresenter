import {describe, expect, it} from 'vitest';
import {contextMenuEntries} from '@renderer/ui/menus/contextMenuEntries';
import {menuSeparator} from '@renderer/ui/menus/menuRows';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';

describe('context commands', () => {
  it('orders clipboard commands and unknown commands last', () => {
    const result = contextMenuEntries([
      {kind: 'item', id: 'unknown', label: 'Other', contextGroup: 'clipboard'},
      {kind: 'item', id: 'cut', label: 'Cut', contextGroup: 'clipboard'},
      {kind: 'item', id: 'undo', label: 'Undo', contextGroup: 'clipboard'},
      {kind: 'item', id: 'paste', label: 'Paste', contextGroup: 'clipboard'},
    ]);
    expect(result.map(row => row.id)).toEqual([
      'undo',
      'cut',
      'paste',
      'unknown',
    ]);
  });
  it('orders the populated groups and keeps a real disabled command with its reason', () => {
    const entries: readonly MenuEntry[] = [
      {kind: 'item', id: 'delete', label: 'Delete', contextGroup: 'delete'},
      menuSeparator('old'),
      {kind: 'item', id: 'hide', label: 'Hide', contextGroup: 'hide'},
      {
        kind: 'item',
        id: 'paste',
        label: 'Paste',
        contextGroup: 'clipboard',
        ...menuAvailability('Clipboard is empty'),
      },
      {kind: 'item', id: 'copy', label: 'Copy', contextGroup: 'clipboard'},
      {kind: 'item', id: 'theme', label: 'Theme'},
      {kind: 'item', id: 'edit', label: 'Edit', contextGroup: 'default'},
      {
        kind: 'item',
        id: 'reload-from-library',
        label: 'Reload',
        contextGroup: 'library',
      },
      {
        kind: 'item',
        id: 'show-in-library',
        label: 'Reveal',
        contextGroup: 'library',
      },
    ];
    const result = contextMenuEntries(entries);
    expect(result.map(row => row.id)).toEqual([
      'edit',
      'context:settings',
      'theme',
      'context:clipboard',
      'copy',
      'paste',
      'context:library',
      'show-in-library',
      'reload-from-library',
      'context:hide',
      'hide',
      'context:delete',
      'delete',
    ]);
    expect(result.find(row => row.id === 'paste')).toMatchObject({
      disabled: true,
      title: 'Clipboard is empty',
    });
  });
  it('removes empty parents and unused separators', () => {
    const result = contextMenuEntries([
      menuSeparator('start'),
      {
        kind: 'item',
        id: 'empty',
        label: 'Empty',
        submenu: [],
      },
      {
        kind: 'item',
        id: 'parent',
        label: 'Parent',
        submenu: [
          menuSeparator('start'),
          {kind: 'item', id: 'real', label: 'Real'},
          menuSeparator('end'),
        ],
      },
      menuSeparator('end'),
    ]);
    expect(result.map(row => row.id)).toEqual(['parent']);
    expect(result[0]).toMatchObject({id: 'parent', submenu: [{id: 'real'}]});
  });
});
