import {shortcutText} from '@renderer/ui/keys/commandBindings';
import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import type {MenuEntry} from '@renderer/ui/menus/menuModel';
import {menuSeparator} from '@renderer/ui/menus/menuRows';

export function preferencesEntry(): MenuEntry {
  return {
    kind: 'item',
    id: 'preferences',
    label: windowCommandLabels.preferences,
    command: 'app.preferences',
    meta: shortcutText('app.preferences'),
    onSelect: () => window.llp?.window.openPreferences(),
  };
}

/** The 도움말 menu (spec 11). */
export function helpMenuEntries(actions: {
  readonly showAbout: () => void;
}): readonly MenuEntry[] {
  return [
    preferencesEntry(),
    {
      kind: 'item',
      id: 'screens',
      label: '화면 설정…',
      onSelect: () => window.llp?.window.openScreens(),
    },
    {
      kind: 'item',
      id: 'shortcuts',
      label: '단축키…',
      onSelect: () => window.llp?.window.openPreferences('shortcuts'),
    },
    menuSeparator('help'),
    {
      kind: 'item',
      id: 'manual',
      label: '사용 설명서',
      onSelect: () => window.llp?.window.openManual(),
    },
    menuSeparator('about'),
    {
      kind: 'item',
      id: 'logs',
      label: '기록 폴더 열기',
      command: 'app.openLogs',
      onSelect: () => window.llp?.window.openLogFolder(),
    },
    {
      kind: 'item',
      id: 'update',
      label: '업데이트 확인',
      command: 'app.checkUpdate',
      onSelect: () => window.llp?.update.check(),
    },
    {
      kind: 'item',
      id: 'version',
      label: '버전 정보',
      command: 'app.about',
      onSelect: actions.showAbout,
    },
  ];
}
