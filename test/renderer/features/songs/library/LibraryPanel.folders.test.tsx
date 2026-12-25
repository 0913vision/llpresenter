import {fireEvent, screen, waitFor} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {setup} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {LIBRARY_SONGS_DRAG_MIME} from '@core/schema/songs/libraryFolders';

it('creates a folder inline and retains an invalid Windows name for correction', async () => {
  const fixture = libraryFixture();
  const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
    ok: true,
    value: {id: '우리 곡', revision: null},
  });
  const {user} = await setup(fixture);
  await user.click(screen.getByRole('button', {name: '추가'}));
  await user.click(screen.getByRole('menuitem', {name: '새 폴더'}));
  const name = await screen.findByRole('textbox', {name: '폴더 이름'});
  fireEvent.change(name, {target: {value: '우리/곡'}});
  await user.keyboard('{Enter}');
  expect(name.getAttribute('aria-invalid')).toBe('true');
  expect(edit).not.toHaveBeenCalled();
  fireEvent.change(name, {target: {value: '우리 곡'}});
  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      type: 'library.folder.create',
      name: '우리 곡',
      sort: 'title',
    }),
  );
});

it('renames a folder from the keyboard and restores focus on cancel', async () => {
  const fixture = libraryFixture();
  vi.spyOn(fixture.api.library, 'folders').mockResolvedValue(['우리 곡']);
  const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
    ok: true,
    value: {id: '새 폴더', revision: null},
  });
  await setup(fixture);
  const row = await screen.findByRole('option', {name: '우리 곡 (접힘)'});
  fireEvent.keyDown(row, {key: 'Enter'});
  fireEvent.keyDown(screen.getByRole('textbox', {name: '폴더 이름'}), {
    key: 'Escape',
  });
  const restored = screen.getByRole('option', {name: '우리 곡 (접힘)'});
  expect(document.activeElement).toBe(restored);
  fireEvent.keyDown(restored, {key: 'Enter'});
  const field = screen.getByRole('textbox', {name: '폴더 이름'});
  fireEvent.change(field, {target: {value: '새 폴더'}});
  fireEvent.keyDown(field, {key: 'Enter'});
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      type: 'library.folder.rename',
      folder: '우리 곡',
      name: '새 폴더',
    }),
  );
});

it('drags a song selection as one batch and ignores a malformed drop', async () => {
  const fixture = libraryFixture();
  vi.spyOn(fixture.api.library, 'folders').mockResolvedValue(['우리 곡']);
  const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
    ok: true,
    value: {id: '우리 곡', revision: null},
  });
  const {user} = await setup(fixture);
  const first = screen.getByRole('option', {name: '찬송 2'});
  const second = screen.getByRole('option', {name: '찬송 10'});
  const target = await screen.findByRole('option', {name: '우리 곡 (접힘)'});
  await user.click(first);
  fireEvent.click(second, {ctrlKey: true});
  const payload = new Map<string, string>();
  fireEvent.dragStart(second, {
    dataTransfer: {
      setData: (kind: string, data: string) => payload.set(kind, data),
    },
  });
  fireEvent.drop(target, {
    dataTransfer: {
      types: [LIBRARY_SONGS_DRAG_MIME],
      getData: () => '[false]',
    },
  });
  expect(edit).not.toHaveBeenCalled();
  fireEvent.drop(target, {
    dataTransfer: {
      types: [LIBRARY_SONGS_DRAG_MIME],
      getData: (kind: string) => payload.get(kind),
    },
  });
  expect(edit).toHaveBeenCalledWith({
    type: 'library.folder.move',
    folder: '우리 곡',
    songs: [first.dataset['value'], second.dataset['value']],
  });
});

it.each(['empty space', 'a root song'])(
  'drops back to the root over %s',
  async target => {
    const fixture = libraryFixture();
    const folder = '우리 곡';
    vi.spyOn(fixture.api.library, 'folders').mockResolvedValue([folder]);
    const entries = fixture
      .list()
      .map(song => (song.title === '찬송 10' ? {...song, folder} : song));
    const moved = entries.find(song => song.folder === folder);
    if (!moved) throw new Error('Missing song in folder');
    vi.spyOn(fixture.api.songs, 'list').mockResolvedValue(entries);
    const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
      ok: true,
      value: {id: 'songs', revision: null},
    });
    const {user} = await setup(fixture);
    await user.click(
      await screen.findByRole('option', {name: '우리 곡 (접힘)'}),
    );
    const child = screen.getByRole('option', {name: '찬송 10'});
    const viewport = screen.getByRole('listbox').parentElement;
    if (viewport === null) throw new Error('Missing song list viewport');
    const destination =
      target === 'empty space'
        ? viewport
        : screen.getByRole('option', {name: '찬송 2'});
    const dataTransfer = {
      types: [LIBRARY_SONGS_DRAG_MIME],
      dropEffect: 'none',
      getData: () => JSON.stringify([moved.id]),
    };
    expect(screen.queryByRole('option', {name: '최상위'})).toBeNull();
    fireEvent.dragOver(child, {dataTransfer});
    expect(viewport.hasAttribute('data-root-drag-over')).toBe(false);
    fireEvent.drop(child, {dataTransfer});
    expect(edit).not.toHaveBeenCalled();
    fireEvent.dragOver(destination, {dataTransfer});
    expect(viewport.hasAttribute('data-root-drag-over')).toBe(true);
    expect(dataTransfer.dropEffect).toBe('move');
    fireEvent.drop(destination, {dataTransfer});
    expect(edit).toHaveBeenCalledWith({
      type: 'library.folder.move',
      folder: null,
      songs: [moved.id],
    });
    expect(viewport.hasAttribute('data-root-drag-over')).toBe(false);
  },
);

it('protects the fixed hymn folder in the menu and on Delete', async () => {
  const fixture = libraryFixture();
  vi.spyOn(fixture.api.library, 'folders').mockResolvedValue(['hymns']);
  const edit = vi.spyOn(fixture.api.content, 'edit');
  const {user} = await setup(fixture);
  const folder = await screen.findByRole('option', {name: '찬송가 (접힘)'});
  fireEvent.contextMenu(folder);
  fireEvent.keyDown(folder, {key: 'Enter'});
  expect(screen.queryByRole('textbox', {name: '폴더 이름'})).toBeNull();
  expect(screen.queryByRole('menuitem', {name: '삭제'})).toBeNull();
  expect(screen.queryByRole('menuitem', {name: '이름 바꾸기'})).toBeNull();
  await user.keyboard('{Escape}');
  await user.click(folder);
  await user.keyboard('{Delete}');
  expect(edit).not.toHaveBeenCalled();
});

it('creates a folder with hymn sort selected', async () => {
  const fixture = libraryFixture();
  const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
    ok: true,
    value: {id: 'Folder', revision: null},
  });
  const {user} = await setup(fixture);
  await user.click(screen.getByRole('button', {name: '추가'}));
  await user.click(screen.getByRole('menuitem', {name: '새 폴더'}));
  const name = await screen.findByRole('textbox', {name: '폴더 이름'});
  fireEvent.change(name, {target: {value: 'Folder'}});
  await user.selectOptions(
    screen.getByRole('combobox', {name: '정렬'}),
    'hymn',
  );
  await user.click(name);
  await user.keyboard('{Enter}');
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      type: 'library.folder.create',
      name: 'Folder',
      sort: 'hymn',
    }),
  );
});
