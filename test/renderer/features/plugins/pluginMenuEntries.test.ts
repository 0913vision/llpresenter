import {expect, it, vi} from 'vitest';
import {pluginMenuEntries} from '@renderer/features/plugins/pluginMenuEntries';
import type {PluginEntry} from '@core/schema/plugins/state';
import {menuItems} from '@renderer/ui/menus/menuModel';

it('sorts enabled plugins and carries the starting and failure reasons', () => {
  const active: PluginEntry = {
    key: 1,
    name: 'Clock',
    status: 'on',
    enabled: true,
    available: true,
    ui: {page: 'index.html', width: 400, height: 300},
  };
  const open = vi.fn();
  const manage = vi.fn();
  const entries = pluginMenuEntries(
    [
      active,
      {...active, key: 2, name: 'Audio', status: 'problem', reason: 'Failed'},
      {...active, key: 3, name: 'Board', status: 'starting'},
      {...active, key: 4, name: 'Disabled', status: 'off', enabled: false},
    ],
    open,
    manage,
  );
  const items = menuItems(entries);
  expect(items).toMatchObject([
    {label: 'Audio…', disabled: true, title: 'Failed'},
    {label: 'Board…', disabled: true, title: '플러그인을 시작하는 중입니다.'},
    {label: 'Clock…', disabled: false},
    {label: '플러그인 관리…'},
  ]);
  items[2]?.onSelect?.();
  items[3]?.onSelect?.();
  expect(open).toHaveBeenCalledExactlyOnceWith(1);
  expect(manage).toHaveBeenCalledOnce();
  expect(pluginMenuEntries([], open, manage).map(entry => entry.kind)).toEqual([
    'item',
  ]);
});

it('disables an enabled plugin that supplies no page', () => {
  const entries = pluginMenuEntries(
    [{key: 1, name: 'Worker', status: 'on', enabled: true, available: true}],
    vi.fn(),
    vi.fn(),
  );
  expect(menuItems(entries)[0]).toMatchObject({
    disabled: true,
    title: '조작 창이 없는 플러그인입니다.',
  });
});
