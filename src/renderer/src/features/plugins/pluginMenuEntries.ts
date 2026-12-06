import type {PluginEntry} from '@core/schema/plugins/state';
import {menuAvailability, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {PLUGIN_STARTING, PLUGIN_UNAVAILABLE} from './usePlugins';

export const PLUGIN_MENU = '플러그인';
const PLUGIN_NO_UI = '조작 창이 없는 플러그인입니다.';

export function pluginMenuEntries(
  plugins: readonly PluginEntry[],
  open: (key: number) => void,
  manage: () => void,
): MenuEntry[] {
  const entries: MenuEntry[] = plugins
    .filter(plugin => plugin.enabled)
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    .map(plugin => ({
      kind: 'item',
      id: `plugin-${plugin.key}`,
      label: `${plugin.name}…`,
      onSelect: () => open(plugin.key),
      ...menuAvailability(
        !plugin.ui
          ? PLUGIN_NO_UI
          : plugin.status === 'on'
            ? undefined
            : plugin.status === 'starting'
              ? PLUGIN_STARTING
              : (plugin.reason ?? PLUGIN_UNAVAILABLE),
      ),
    }));
  if (entries.length > 0) {
    entries.push({kind: 'separator', id: 'manage-plugins-divider'});
  }
  entries.push({
    kind: 'item',
    id: 'manage-plugins',
    label: '플러그인 관리…',
    onSelect: manage,
  });
  return entries;
}
