import {describe, expect, it} from 'vitest';
import {menuSeparator} from '@renderer/ui/menus/menuRows';

describe('menuSeparator', () => {
  it('makes a divider entry', () => {
    expect(menuSeparator('a')).toEqual({kind: 'separator', id: 'a'});
  });
});
