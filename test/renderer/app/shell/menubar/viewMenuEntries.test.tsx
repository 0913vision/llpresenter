import {cleanup} from '@testing-library/react';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {useShowToolTab} from '@renderer/features/tools/showToolTab';
import {useMacroPalette} from '@renderer/features/tools/macros/actions/useMacroPalette';
import {
  showViewMenuEntries,
  viewMenuEntries,
  type ContinuousRow,
} from '@renderer/app/shell/menubar/viewMenuEntries';
import {menuItems} from '@renderer/ui/menus/menuModel';
import {fullScreenRow} from '@renderer/app/shell/menubar/viewToggles';

afterEach(() => {
  cleanup();
  delete window.llp;
  useMacroPalette.getState().close();
});

const mockCommand = vi.hoisted(() => ({
  probeCommand: vi.fn(),
  runCommandAt: vi.fn(),
}));
vi.mock('@renderer/ui/keys/commandProbe', () => mockCommand);

const CONTINUOUS_OFF = {on: false, reason: undefined, toggle: () => undefined};
const idleFullScreen = fullScreenRow(false);

describe('the 보기 menu', () => {
  it('opens the passage finder through the focused command and shows its shortcut', () => {
    const place = document.createElement('button');
    const finder = () =>
      menuItems(
        viewMenuEntries({
          onWorkspace: undefined,
          onMedia: undefined,
          fullScreen: idleFullScreen,
          place,
        }),
      ).find(row => row.id === 'bible.focus');
    mockCommand.probeCommand.mockReturnValue({found: false});
    expect(finder()?.disabled).toBe(true);
    mockCommand.probeCommand.mockReturnValue({found: true});
    vi.useFakeTimers();
    try {
      const row = finder();
      expect(row).toMatchObject({
        label: '본문 찾기…',
        meta: 'Ctrl B',
        disabled: false,
      });
      row?.onSelect?.();
      vi.runAllTimers();
      expect(mockCommand.runCommandAt).toHaveBeenCalledExactlyOnceWith(
        'bible.focus',
        place,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('checks the active slide view and runs the visible switch', () => {
    const change = vi.fn();
    const row = (mode: 'list' | 'grid', enabled = true) =>
      menuItems(
        viewMenuEntries({
          onWorkspace: undefined,
          onMedia: undefined,
          fullScreen: idleFullScreen,
          slides: {mode, change: enabled ? change : undefined},
        }),
      ).find(item => item.id === 'slide-view');
    expect(row('list', false)).toMatchObject({
      disabled: true,
      title: '이 창에서는 사용할 수 없습니다.',
    });
    for (const mode of ['list', 'grid'] as const) {
      const choices = menuItems(row(mode)?.submenu ?? []);
      expect(choices.map(item => [item.id, item.checked])).toEqual([
        ['list', mode === 'list'],
        ['grid', mode === 'grid'],
      ]);
      choices.find(item => !item.checked)?.onSelect?.();
    }

    expect(change.mock.calls).toEqual([['grid'], ['list']]);
  });

  it('omits unfinished rows throughout the view menu', () => {
    const entries = viewMenuEntries({
      onWorkspace: undefined,
      onMedia: undefined,
      fullScreen: idleFullScreen,
    });
    const rows = menuItems(entries);
    expect(rows.map(row => row.id)).not.toContain('preview');
    for (const row of rows) {
      expect(row).not.toHaveProperty('unimplemented');
      for (const child of row.submenu ?? []) {
        expect(child).not.toHaveProperty('unimplemented');
      }
    }
  });

  it('shows 이어서 진행 as a check that follows the choice and flips it', () => {
    const toggle = vi.fn();
    const find = (continuous: ContinuousRow) =>
      menuItems(showViewMenuEntries(continuous, CONTINUOUS_OFF)).find(
        row => row.id === 'continuous',
      );
    expect(find({on: false, reason: undefined, toggle})).toMatchObject({
      check: 'checkbox',
      checked: false,
      disabled: false,
    });
    const on = find({on: true, reason: undefined, toggle});
    expect(on).toMatchObject({check: 'checkbox', checked: true});
    on?.onSelect?.();
    expect(toggle).toHaveBeenCalledOnce();
    expect(
      find({
        on: false,
        reason: '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
        toggle,
      }),
    ).toMatchObject({
      disabled: true,
      title: '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
    });
  });

  it('exposes a separate continuous grid check', () => {
    const toggle = vi.fn();
    const rows = menuItems(
      showViewMenuEntries(CONTINUOUS_OFF, {
        on: true,
        reason: undefined,
        toggle,
      }),
    );
    const grid = rows.find(row => row.id === 'continuous-grid');
    expect(grid).toMatchObject({check: 'checkbox', checked: true});
    expect(rows.find(row => row.id === 'continuous')).toMatchObject({
      checked: false,
    });
    grid?.onSelect?.();
    expect(toggle).toHaveBeenCalledOnce();
  });

  it('explains unavailable workspace and media handlers', () => {
    const rows = menuItems(
      viewMenuEntries({
        onWorkspace: undefined,
        onMedia: undefined,
        fullScreen: idleFullScreen,
      }),
    );
    for (const id of [
      'workspace.show',
      'workspace.prep',
      'workspace.library',
      'workspace.themes',
      'tool.timer',
      'palette',
    ]) {
      expect(rows.find(row => row.id === id)).toMatchObject({
        disabled: true,
        title: '이 창에서는 사용할 수 없습니다.',
      });
    }
    expect(rows.find(row => row.id === 'workspace.media')).toMatchObject({
      disabled: true,
      title: '이 창에서는 사용할 수 없습니다.',
    });
  });

  it('shows the workspace tab shortcuts in toolbar order', () => {
    const onWorkspace = vi.fn();
    const rows = menuItems(
      viewMenuEntries({
        onWorkspace,
        onMedia: undefined,
        fullScreen: idleFullScreen,
      }),
    ).filter(
      row =>
        row.command?.startsWith('workspace.') &&
        row.command !== 'workspace.media',
    );
    expect(rows.map(row => [row.label, row.meta])).toEqual([
      ['진행', 'Ctrl 1'],
      ['준비', 'Ctrl 2'],
      ['라이브러리', 'Ctrl 3'],
      ['테마', 'Ctrl 4'],
    ]);
    for (const row of rows) row.onSelect?.();
    expect(onWorkspace.mock.calls).toEqual([
      ['show'],
      ['prep'],
      ['library'],
      ['screens'],
    ]);
  });

  it('opens a 진행 도구 tab in 진행', () => {
    const onWorkspace = vi.fn();
    const entries = viewMenuEntries({
      onWorkspace,
      onMedia: () => undefined,
      fullScreen: idleFullScreen,
    });
    const timer = entries.find(entry => entry.id === 'tool.timer');
    if (timer?.kind !== 'item') throw new Error('Missing timer row');
    timer.onSelect?.();
    expect(useShowToolTab.getState().tool).toBe('timer');
    expect(onWorkspace).toHaveBeenCalledWith('show');
  });

  it('opens the existing palette in the macro tool', () => {
    const onWorkspace = vi.fn();
    const item = viewMenuEntries({
      onWorkspace,
      onMedia: undefined,
      fullScreen: idleFullScreen,
    }).find(entry => entry.id === 'palette');
    if (item?.kind !== 'item') throw new Error('Missing palette row');
    item.onSelect?.();
    expect(useMacroPalette.getState().open).toBe(true);
    expect(useShowToolTab.getState().tool).toBe('macro');
    expect(onWorkspace).toHaveBeenCalledExactlyOnceWith('show');
  });
});
