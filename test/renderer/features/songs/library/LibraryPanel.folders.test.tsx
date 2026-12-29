import {act, fireEvent, screen, waitFor} from '@testing-library/react';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {expect, it, vi} from 'vitest';
import {setup} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {LIBRARY_SONGS_DRAG_MIME} from '@core/schema/songs/libraryFolders';

function mockFolderFeed(initial: string[]) {
  const fixture = libraryFixture();
  let names = initial;
  const listeners = new Set<(next: readonly string[]) => void>();
  vi.spyOn(fixture.api.library, 'folders').mockImplementation(
    async () => names,
  );
  vi.spyOn(fixture.api.library, 'subscribeFolders').mockImplementation(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  );
  const edit = vi
    .spyOn(fixture.api.content, 'edit')
    .mockImplementation(async command => {
      if (command.type === 'library.folder.create') {
        names = [...names, command.name];
      } else if (command.type === 'library.folder.delete') {
        names = names.filter(name => name !== command.folder);
      } else if (command.type === 'library.folder.restore') {
        names = [...names, command.name];
      } else if (command.type === 'library.folder.rename') {
        names = names.map(name =>
          name === command.folder ? command.name : name,
        );
      } else {
        throw new Error('Unexpected folder edit');
      }
      for (const listener of listeners) listener(names);
      return {ok: true, value: {id: 'folder', revision: null}};
    });
  return {fixture, edit};
}

function expectFocused(name: string) {
  const row = screen.getByRole('option', {name});
  expect(document.activeElement).toBe(row);
  expect(row.getAttribute('aria-selected')).toBe('true');
  expect(screen.queryByRole('textbox', {name: '폴더 이름'})).toBeNull();
}

it('counts songs inside a collapsed folder and only matches during search', async () => {
  const folder = '우리 곡';
  const {fixture} = mockFolderFeed([folder]);
  vi.spyOn(fixture.api.songs, 'list').mockResolvedValue(
    fixture.list().map(song => ({...song, folder})),
  );
  const {user} = await setup(fixture);
  await screen.findByRole('option', {name: '우리 곡 (접힘)'});
  expect(screen.getByText('3개')).toBeDefined();

  const input = screen.getByRole('textbox', {name: '라이브러리 검색'});
  await user.type(input, '찬송');
  await screen.findByText('2개');
  await user.clear(input);
  await screen.findByText('3개');
});

it('deletes a populated folder immediately and restores its songs on undo', async () => {
  const folder = '우리 곡';
  const {fixture, edit} = mockFolderFeed([folder]);
  const root = fixture.list();
  const songs = root.map(song =>
    song.title === '만복의 근원 하나님' ? song : {...song, folder},
  );
  vi.spyOn(fixture.api.songs, 'list').mockResolvedValue(songs);
  const apply = edit.getMockImplementation();
  if (!apply) throw new Error('Missing folder edits');
  edit.mockImplementation(async command => {
    const result = await apply(command);
    if (command.type === 'library.folder.delete') fixture.pushList(root);
    if (command.type === 'library.folder.restore') {
      fixture.pushList(
        root.map(song =>
          command.songs.includes(song.id)
            ? {...song, folder: command.name}
            : song,
        ),
      );
    }
    return result;
  });
  const {user} = await setup(fixture);
  fireEvent.contextMenu(
    await screen.findByRole('option', {name: '우리 곡 (접힘)'}),
  );
  await user.click(screen.getByRole('menuitem', {name: '삭제'}));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await waitFor(() =>
    expect(edit).toHaveBeenCalledWith({
      type: 'library.folder.delete',
      folder,
      confirmed: true,
    }),
  );
  await screen.findByRole('option', {name: '찬송 10'});
  await act(async () => undoTimeline.replay('undo', vi.fn()));
  const restore = edit.mock.lastCall?.[0];
  if (restore?.type !== 'library.folder.restore') {
    throw new Error('Missing restore');
  }
  expect(restore.name).toBe(folder);
  expect(restore.sort).toBe('title');
  expect([...restore.songs].sort()).toEqual(
    songs
      .filter(song => song.folder === folder)
      .map(song => song.id)
      .sort(),
  );
  const restored = await screen.findByRole('option', {name: '우리 곡 (접힘)'});
  expect(screen.queryByRole('option', {name: '찬송 10'})).toBeNull();
  await user.click(restored);
  expect(screen.getByRole('option', {name: '찬송 10'})).toBeDefined();
  expect(screen.getByRole('option', {name: '찬송 2'})).toBeDefined();
});

it('restores an empty folder from its notice and closes only when it returns', async () => {
  const fixture = libraryFixture();
  const folder = '우리 곡';
  vi.spyOn(fixture.api.library, 'folders').mockResolvedValue([folder]);
  const subscribe = vi.spyOn(fixture.api.library, 'subscribeFolders');
  const edit = vi.spyOn(fixture.api.content, 'edit').mockResolvedValue({
    ok: true,
    value: {id: folder, revision: null},
  });
  const {user, onProblem} = await setup(fixture);
  fireEvent.contextMenu(
    await screen.findByRole('option', {name: '우리 곡 (접힘)'}),
  );
  await user.click(screen.getByRole('menuitem', {name: '삭제'}));
  await waitFor(() =>
    expect(onProblem.mock.lastCall?.[0].title).toBe('우리 곡 삭제함'),
  );
  const notice = onProblem.mock.lastCall?.[0];
  const close = vi.fn();
  const stop = notice?.subscribeUntilResolved?.(close);
  const push = subscribe.mock.lastCall?.[0];
  push?.([]);
  expect(close).not.toHaveBeenCalled();
  await act(async () => notice?.actions?.[0]?.onSelect());
  expect(edit).toHaveBeenLastCalledWith({
    type: 'library.folder.restore',
    name: folder,
    sort: 'title',
    songs: [],
  });
  push?.([folder]);
  expect(close).toHaveBeenCalledOnce();
  stop?.();
});

it('creates a folder inline and retains an invalid Windows name for correction', async () => {
  const {fixture, edit} = mockFolderFeed([]);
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
  await waitFor(() => expectFocused('우리 곡 (접힘)'));
  await act(async () => undoTimeline.replay('undo', vi.fn()));
  await waitFor(() => expectFocused('만복의 근원 하나님'));

  expect(edit).toHaveBeenLastCalledWith({
    type: 'library.folder.delete',
    folder: '우리 곡',
    confirmed: false,
  });
  await act(async () => undoTimeline.replay('redo', vi.fn()));
  await waitFor(() => expectFocused('우리 곡 (접힘)'));
  expect(edit).toHaveBeenLastCalledWith({
    type: 'library.folder.create',
    name: '우리 곡',
    sort: 'title',
  });
});

it('renames a folder from the keyboard and restores focus on cancel', async () => {
  const {fixture, edit} = mockFolderFeed(['우리 곡']);
  await setup(fixture);
  const row = await screen.findByRole('option', {name: '우리 곡 (접힘)'});
  fireEvent.keyDown(row, {key: 'Enter'});
  fireEvent.keyDown(screen.getByRole('textbox', {name: '폴더 이름'}), {
    key: 'Escape',
  });
  const restored = screen.getByRole('option', {name: '우리 곡 (접힘)'});
  await waitFor(() => expect(document.activeElement).toBe(restored));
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
  await waitFor(() => expectFocused('새 폴더 (접힘)'));
  await act(async () => undoTimeline.replay('undo', vi.fn()));
  await waitFor(() => expectFocused('우리 곡 (접힘)'));
  expect(edit).toHaveBeenLastCalledWith({
    type: 'library.folder.rename',
    folder: '새 폴더',
    name: '우리 곡',
  });
  await act(async () => undoTimeline.replay('redo', vi.fn()));
  await waitFor(() => expectFocused('새 폴더 (접힘)'));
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
  await act(async () => undoTimeline.replay('undo', vi.fn()));
  expect(edit).toHaveBeenLastCalledWith({
    type: 'library.folder.distribute',
    moves: [
      {id: first.dataset['value'], folder: null},
      {id: second.dataset['value'], folder: null},
    ],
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
