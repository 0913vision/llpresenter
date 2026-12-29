import {BUILT_IN_THEMES} from '@core/theme';
import {MEDIA_THEME_IDS} from '@core/theme/builtIn/ids';
import {expect, it, vi} from 'vitest';
import {ORDER_FULL_REASON} from '@renderer/session/service/serviceOrderEdits';
import {menuItems, type MenuEntry} from '@renderer/ui/menus/menuModel';
import {
  fitOrderMenu,
  serviceOrderMenuEntries,
  type ServiceOrderMenuInput,
} from '@renderer/features/service/order/menu/serviceOrderMenu';

it('blocks cutting a section with a live child while allowing header deletion', () => {
  const entries = menuItems(
    serviceOrderMenuEntries({
      row: {kind: 'header', id: 'row', title: '구역'},
      editable: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      moveUp: vi.fn(),
      moveDown: vi.fn(),
      cutReason: '화면에 나가는 중입니다.',
      clipboard: {
        cut: vi.fn(),
        copy: vi.fn(),
        paste: vi.fn(),
        copyReason: undefined,
        pasteReason: undefined,
      },
    }),
  );
  expect(entries.find(entry => entry.id === 'cut')?.disabled).toBe(true);
  expect(entries.find(entry => entry.id === 'delete')?.disabled).toBeFalsy();
});

it('explains when selected rows cannot move farther', () => {
  const entries = menuItems(
    serviceOrderMenuEntries({
      row: {kind: 'song', id: 'row', title: '곡'},
      editable: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      moveUp: vi.fn(),
      moveDown: vi.fn(),
      moveUpReason: '선택한 항목이 맨 위에 있습니다.',
      moveDownReason: '선택한 항목이 맨 아래에 있습니다.',
    }),
  );
  expect(entries.find(row => row.id === 'move-up')).toMatchObject({
    disabled: true,
    title: '선택한 항목이 맨 위에 있습니다.',
  });
  expect(entries.find(row => row.id === 'move-down')).toMatchObject({
    disabled: true,
    title: '선택한 항목이 맨 아래에 있습니다.',
  });
});

it('omits the unavailable editor group without an empty separator in prep', () => {
  const entries = serviceOrderMenuEntries({
    row: {kind: 'song', id: 'row', title: '곡'},
    editable: true,
    openInPrep: undefined,
    rename: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
  });
  expect(
    entries.map(entry => (entry.kind === 'separator' ? '|' : entry.id)),
  ).toEqual([
    'save-to-library',
    'reload-from-library',
    '|',
    'cut',
    'copy',
    'paste',
    'duplicate',
    'move-up',
    'move-down',
    'delete',
    '|',
    'show-in-library',
    'export-bundle',
  ]);
});

it('gives cut the same reason as delete for a protected row', () => {
  const entries = menuItems(
    serviceOrderMenuEntries({
      row: {kind: 'song', id: 'row', title: '곡'},
      editable: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      removeReason: '출력 중입니다.',
      clipboard: {
        cut: vi.fn(),
        copy: vi.fn(),
        paste: vi.fn(),
        copyReason: undefined,
        pasteReason: undefined,
      },
    }),
  );
  for (const id of ['cut', 'delete']) {
    expect(entries.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '출력 중입니다.',
    });
  }
});

it('explains protected edits and unavailable library actions', () => {
  const input: ServiceOrderMenuInput = {
    row: {kind: 'header', id: 'row', title: '구역'},
    editable: false,
    openInPrep: undefined,
    rename: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
  };
  const header = menuItems(serviceOrderMenuEntries(input));
  expect(
    header.some(row => ['hide', 'color', 'destination'].includes(row.id)),
  ).toBe(false);
  for (const id of ['rename', 'cut', 'delete']) {
    expect(header.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '현재 예배 순서는 편집할 수 없습니다.',
    });
  }
  const song = {
    ...input,
    editable: true,
    row: {...input.row, kind: 'song' as const},
  };
  const missing = menuItems(serviceOrderMenuEntries(song));
  expect(
    missing.some(row => ['hide', 'color', 'destination'].includes(row.id)),
  ).toBe(false);
  expect(missing.find(row => row.id === 'show-in-library')).toMatchObject({
    command: 'service.revealLibrary',
    title: '이 창에서는 사용할 수 없습니다.',
  });
  const loading = menuItems(
    serviceOrderMenuEntries({
      ...song,
      song: {
        save: vi.fn(),
        reload: vi.fn(),
        locked: true,
        reason: '불러오는 중',
        showInLibrary: undefined,
      },
    }),
  );
  for (const id of [
    'save-to-library',
    'reload-from-library',
    'show-in-library',
  ]) {
    expect(loading.find(row => row.id === id)?.title).toBe('불러오는 중');
  }
});

it('puts the item editor after library transfer actions and runs it', () => {
  const editSong = vi.fn();
  const entries = serviceOrderMenuEntries({
    row: {kind: 'song', id: 'row', title: '곡'},
    editable: true,
    openInPrep: undefined,
    rename: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    editSong: {editSong},
  });
  const ids = entries.map(entry =>
    entry.kind === 'separator' ? '|' : entry.id,
  );
  expect(ids.slice(0, 5)).toEqual([
    'save-to-library',
    'reload-from-library',
    '|',
    'edit-song',
    '|',
  ]);
  const rows = menuItems(entries);
  rows.find(row => row.id === 'edit-song')?.onSelect?.();
  expect(editSong).toHaveBeenCalledOnce();
});

it('disables 곡 편집 without a song and both while the song loads', () => {
  const base: ServiceOrderMenuInput = {
    row: {kind: 'song', id: 'row', title: '곡'},
    editable: true,
    openInPrep: undefined,
    rename: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    editSong: {editSong: undefined},
  };
  const missing = menuItems(serviceOrderMenuEntries(base));
  expect(missing.find(row => row.id === 'edit-song')).toMatchObject({
    disabled: true,
    title: '곡을 찾을 수 없습니다.',
  });
  const loading = menuItems(
    serviceOrderMenuEntries({
      ...base,
      song: {
        save: vi.fn(),
        reload: vi.fn(),
        locked: true,
        reason: '불러오는 중',
        showInLibrary: undefined,
      },
    }),
  );
  for (const id of ['edit-song']) {
    expect(loading.find(row => row.id === id)?.title).toBe('불러오는 중');
  }
});

it('does not add the editor rows in 진행', () => {
  const entries = serviceOrderMenuEntries({
    row: {kind: 'song', id: 'row', title: '곡'},
    editable: true,
    openInPrep: undefined,
    rename: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
  });
  expect(menuItems(entries).some(row => row.id === 'edit-order')).toBe(false);
});

it('disables 복제 with the limit sentence when the 예배 순서 is full', () => {
  const entries = menuItems(
    serviceOrderMenuEntries({
      row: {kind: 'song', id: 'row', title: '곡'},
      editable: true,
      full: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
    }),
  );
  expect(entries.find(row => row.id === 'duplicate')).toMatchObject({
    disabled: true,
    title: ORDER_FULL_REASON,
  });
});

it('fits the menu to 진행, to several rows, and names how many rows a command takes', () => {
  const entry = (id: string, label: string): MenuEntry => ({
    kind: 'item',
    id,
    label,
  });
  const entries: readonly MenuEntry[] = [
    entry('open', '열기'),
    {kind: 'separator', id: 'edit'},
    entry('cut', '잘라내기'),
    entry('copy', '복사'),
    entry('duplicate', '복제'),
    entry('move-up', '위로 이동'),
    entry('delete', '삭제'),
  ];
  const ids = (fitted: readonly MenuEntry[]) => fitted.map(item => item.id);

  expect(
    ids(fitOrderMenu(entries, {workspace: 'prep', count: 1, copies: 1})),
  ).toEqual(['open', 'edit', 'cut', 'copy', 'duplicate', 'move-up', 'delete']);
  expect(
    ids(fitOrderMenu(entries, {workspace: 'show', count: 1, copies: 1})),
  ).toEqual(['open', 'edit', 'cut', 'copy', 'duplicate', 'delete']);

  const many = menuItems(
    fitOrderMenu(entries, {workspace: 'prep', count: 3, copies: 5}),
  );
  expect(many.map(item => item.label)).toEqual([
    '5개 잘라내기',
    '5개 복사',
    '5개 복제',
    '위로 이동',
    '3개 삭제',
  ]);
});

it.each(['video', 'image', 'audio'] as const)(
  'offers end behavior for %s media',
  kind => {
    const change = vi.fn();
    const entries = serviceOrderMenuEntries({
      row: {kind: 'media', id: 'media', title: 'Media'},
      editable: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      mediaEnd: {kind, current: 'stop', change},
      mediaTheme: {
        current: MEDIA_THEME_IDS.stage,
        themes: BUILT_IN_THEMES,
        change,
      },
    });
    const end = menuItems(entries).find(row => row.id === 'end');
    const theme = menuItems(entries).find(row => row.id === 'media-theme');
    if (kind === 'audio') {
      expect(theme).toBeUndefined();
      expect(end).toBeUndefined();
      return;
    }
    expect(theme?.submenu).toMatchObject([
      {id: MEDIA_THEME_IDS.audienceStage, checked: false},
      {id: MEDIA_THEME_IDS.broadcast, checked: false},
      {id: MEDIA_THEME_IDS.stage, checked: true},
    ]);
    const ids = entries.map(entry => entry.id);
    expect(ids.indexOf('media-theme')).toBe(ids.indexOf('end') + 1);
    menuItems(theme?.submenu ?? [])[1]?.onSelect?.();
    expect(change).toHaveBeenCalledWith(MEDIA_THEME_IDS.broadcast);
    expect(end?.disabled).toBe(kind === 'image');
    expect(end?.submenu).toMatchObject([
      {id: 'end-loop', checked: false},
      {id: 'end-stop', checked: true},
    ]);
    if (kind === 'video') {
      const loop = menuItems(end?.submenu ?? []).find(
        row => row.id === 'end-loop',
      );
      loop?.onSelect?.();
      expect(change).toHaveBeenCalledWith('loop');
    }
  },
);

it.each(['video', 'image', 'audio'] as const)(
  'shows start behavior for %s when applicable',
  kind => {
    const change = vi.fn();
    const entries = serviceOrderMenuEntries({
      row: {kind: 'media', id: 'row', title: 'Video'},
      editable: true,
      openInPrep: undefined,
      rename: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      mediaStart:
        kind === 'audio'
          ? undefined
          : {kind, editable: true, autoplay: false, change},
    });
    const start = menuItems(entries).find(item => item.id === 'media-start');
    if (kind === 'audio') expect(start).toBeUndefined();
    else if (kind === 'image') expect(start?.disabled).toBe(true);
    else {
      expect(start?.submenu).toMatchObject([{checked: false}, {checked: true}]);
    }
  },
);
