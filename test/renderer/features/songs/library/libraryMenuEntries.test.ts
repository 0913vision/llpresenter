import {expect, it, vi} from 'vitest';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {libraryMenuEntries} from '@renderer/features/songs/library/libraryMenuEntries';
import {menuItems} from '@renderer/ui/menus/menuModel';

it('retains specific reasons ahead of busy state and explains busy commands', () => {
  const song = libraryFixture().list()[0];
  if (!song) throw new Error('Missing fixture');
  const input = {
    song,
    appendDisabledReason: undefined,
    busy: true,
    append: vi.fn(),
    open: vi.fn(),
    backup: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    rename: vi.fn(),
    reveal: vi.fn(),
  };
  const busy = menuItems(libraryMenuEntries(input));
  for (const id of [
    'add-to',
    'lyrics',
    'duplicate',
    'rename',
    'delete',
    'backup',
  ]) {
    expect(busy.find(row => row.id === id)).toMatchObject({
      disabled: true,
      title: '작업 중',
    });
  }
  const protectedRows = menuItems(
    libraryMenuEntries({
      ...input,
      appendDisabledReason: '열린 예배 없음',
      song: {...song, access: 'readOnly'},
    }),
  );
  expect(protectedRows.find(row => row.id === 'add-to')?.title).toBe(
    '열린 예배 없음',
  );
  expect(protectedRows.find(row => row.id === 'delete')?.title).toBe(
    '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
  );
  expect(protectedRows.find(row => row.id === 'duplicate')).toMatchObject({
    disabled: true,
    title: '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
  });
});

it('turns 복제 on for an editable song and runs the copy', () => {
  const song = libraryFixture().list()[0];
  if (!song) throw new Error('Missing fixture');
  const duplicate = vi.fn();
  const row = menuItems(
    libraryMenuEntries({
      song,
      appendDisabledReason: undefined,
      busy: false,
      append: vi.fn(),
      open: vi.fn(),
      backup: vi.fn(),
      duplicate,
      remove: vi.fn(),
      rename: vi.fn(),
      reveal: vi.fn(),
    }),
  ).find(entry => entry.id === 'duplicate');
  expect(row).toMatchObject({disabled: false, command: 'edit.duplicate'});
  row?.onSelect?.();
  expect(duplicate).toHaveBeenCalledOnce();
});

it('adds to the open service with one command and no submenu', () => {
  const song = libraryFixture().list()[0];
  if (!song) throw new Error('Missing fixture');
  const append = vi.fn();
  const exportBundle = vi.fn();
  const rows = libraryMenuEntries({
    exportBundle,
    song,
    appendDisabledReason: undefined,
    busy: false,
    append,
    open: vi.fn(),
    backup: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    rename: vi.fn(),
    reveal: vi.fn(),
  });
  expect(menuItems(rows).find(row => row.id === 'delete')).toMatchObject({
    command: 'edit.delete',
  });
  const add = rows[0];
  expect(menuItems(rows).map(row => row.id)).toEqual([
    'add-to',
    'lyrics',
    'duplicate',
    'rename',
    'delete',
    'backup',
    'reveal',
    'export-bundle',
  ]);
  if (add?.kind !== 'item') throw new Error('Missing command');
  expect(add.submenu).toBeUndefined();
  expect(add.disabled).toBe(false);
  add.onSelect?.();
  expect(append).toHaveBeenCalledExactlyOnceWith();
  const exportRow = rows.find(
    row => row.kind === 'item' && row.id === 'export-bundle',
  );
  if (exportRow?.kind !== 'item') throw new Error('Missing export command');
  expect(exportRow).toMatchObject({label: '내보내기…', disabled: false});
  exportRow.onSelect?.();
  expect(exportBundle).toHaveBeenCalledExactlyOnceWith();
});

it('runs 이름 바꾸기 and 파일 위치 열기 as commands, and protects a newer file', () => {
  const song = libraryFixture().list()[0];
  if (!song) throw new Error('Missing fixture');
  const rename = vi.fn();
  const reveal = vi.fn();
  const input = {
    song,
    appendDisabledReason: undefined,
    busy: false,
    append: vi.fn(),
    open: vi.fn(),
    backup: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
    rename,
    reveal,
  };
  const rows = menuItems(libraryMenuEntries(input));
  expect(rows.find(row => row.id === 'backup')).toMatchObject({
    label: '백업에서 열기…',
    disabled: false,
  });
  const renameRow = rows.find(row => row.id === 'rename');
  const revealRow = rows.find(row => row.id === 'reveal');
  expect(renameRow).toMatchObject({label: '이름 바꾸기', disabled: false});
  expect(revealRow).toMatchObject({label: '파일 위치 열기'});
  expect(revealRow?.disabled).not.toBe(true);
  renameRow?.onSelect?.();
  revealRow?.onSelect?.();
  expect(rename).toHaveBeenCalledOnce();
  expect(reveal).toHaveBeenCalledOnce();
  const newer = menuItems(
    libraryMenuEntries({...input, song: {...song, access: 'readOnly'}}),
  );
  expect(newer.find(row => row.id === 'rename')).toMatchObject({
    disabled: true,
    title: '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
  });
});

it('names a newer file, which can be changed in no tab', () => {
  const song = libraryFixture().list()[0];
  if (!song) throw new Error('Missing fixture');
  const rows = menuItems(
    libraryMenuEntries({
      song: {...song, access: 'readOnly'},
      appendDisabledReason: undefined,
      busy: false,
      append: vi.fn(),
      open: vi.fn(),
      backup: vi.fn(),
      duplicate: vi.fn(),
      remove: vi.fn(),
      rename: vi.fn(),
      reveal: vi.fn(),
    }),
  );
  expect(rows.find(row => row.id === 'delete')?.title).toBe(
    '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
  );
});
