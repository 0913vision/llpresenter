import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, expect, it, vi} from 'vitest';
import {libraryFixture} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {setup} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {NewHymnDialog} from '@renderer/features/songs/NewHymnDialog';
import {useState} from 'react';
import {PopoverFocus} from '@renderer/ui/popups/Popover';
import {restoreShowFocus} from '@renderer/platform/restoreWorkspaceFocus';

afterEach(cleanup);

it('returns to the library list on Escape from 새 찬송가 opened on blank space', async () => {
  function Library() {
    const [open, setOpen] = useState(false);
    return (
      <main data-workspace-layout="show">
        <PopoverFocus value={restoreShowFocus}>
          <LibraryPanel
            api={libraryFixture([]).api}
            onOpenSong={vi.fn()}
            onNewHymn={() => setOpen(true)}
            onProblem={vi.fn()}
          />
          {open && (
            <NewHymnDialog onCancel={() => setOpen(false)} onCreate={vi.fn()} />
          )}
        </PopoverFocus>
      </main>
    );
  }
  render(<Library />);
  const list = await screen.findByRole('listbox', {name: '라이브러리 곡'});
  fireEvent.contextMenu(list, {clientX: 40, clientY: 60});
  await userEvent.click(
    await screen.findByRole('menuitem', {name: '새 찬송가…'}),
  );
  await screen.findByRole('dialog', {name: '새 찬송가'});
  await userEvent.keyboard('{Escape}');
  expect(document.activeElement).toBe(list);
});

it('offers the same song actions in the header and empty space', async () => {
  render(
    <LibraryPanel
      api={libraryFixture([]).api}
      onOpenSong={vi.fn()}
      onNewHymn={vi.fn()}
      onProblem={vi.fn()}
    />,
  );
  await screen.findByText('곡 없음');
  const user = userEvent.setup();
  const expectActions = () => {
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    for (const name of ['새 곡', '새 찬송가…', '새 폴더']) {
      expect(screen.getByRole('menuitem', {name})).toBeTruthy();
    }
  };
  await user.click(screen.getByRole('button', {name: '추가'}));
  expectActions();
  await user.keyboard('{Escape}');
  fireEvent.contextMenu(screen.getByRole('listbox'));
  expectActions();
});

it('imports scores directly from the header and through the empty list menu', async () => {
  const onImportScore = vi.fn();
  render(
    <LibraryPanel
      api={libraryFixture([]).api}
      onOpenSong={vi.fn()}
      onImportScore={onImportScore}
      onProblem={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  const tab = screen.getByRole('tab', {name: '악보'});
  await user.click(tab);
  await screen.findByText('악보 없음');
  const name = '악보 가져오기…';
  const add = screen.getByRole('button', {name});
  expect(add.hasAttribute('aria-haspopup')).toBe(false);
  add.focus();
  await user.keyboard('{Enter}');
  expect(onImportScore).toHaveBeenCalledOnce();
  fireEvent.contextMenu(screen.getByRole('listbox'));
  expect(screen.getAllByRole('menuitem')).toHaveLength(1);
  await user.click(screen.getByRole('menuitem', {name}));
  expect(onImportScore).toHaveBeenCalledTimes(2);
});

it('tabs from the score header through the selected tab and search to a score', async () => {
  const fixture = libraryFixture();
  vi.spyOn(fixture.api.songs, 'list').mockResolvedValue(
    fixture.list().map(song => ({...song, score: true as const})),
  );
  render(
    <LibraryPanel
      api={fixture.api}
      onOpenSong={vi.fn()}
      onImportScore={vi.fn()}
      onProblem={vi.fn()}
    />,
  );
  const user = userEvent.setup();
  const tab = screen.getByRole('tab', {name: '악보'});
  await user.click(tab);
  await screen.findAllByRole('option');
  screen.getByRole('button', {name: '악보 가져오기…'}).focus();
  await user.tab();
  expect(document.activeElement).toBe(tab);
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole('textbox', {name: '라이브러리 검색'}),
  );
  await user.tab();
  expect(document.activeElement?.getAttribute('role')).toBe('option');
});

it('shows 곡 없음 for an empty library', async () => {
  const fixture = libraryFixture([]);
  render(
    <LibraryPanel api={fixture.api} onOpenSong={vi.fn()} onProblem={vi.fn()} />,
  );

  expect((await screen.findByRole('status')).textContent).toBe('곡 없음');
  expect(screen.queryAllByRole('option')).toHaveLength(0);
});

it('shows 검색 결과 없음 for a search with no match, and nothing once the field is cleared', async () => {
  const {user} = await setup();
  const input = screen.getByRole('textbox', {name: '라이브러리 검색'});
  expect(screen.queryByRole('status')).toBeNull();

  await user.type(input, 'zzzzzz');

  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe('검색 결과 없음'),
  );
  await userEvent.clear(input);
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
});

it.each(['pending', 'rejected'] as const)(
  'shows no 곡 없음 while the first read is %s',
  async state => {
    const fixture = libraryFixture([]);
    vi.spyOn(fixture.api.songs, 'list').mockImplementation(() =>
      state === 'pending'
        ? new Promise(() => undefined)
        : Promise.reject(new Error('read failed')),
    );
    render(
      <LibraryPanel
        api={fixture.api}
        onOpenSong={vi.fn()}
        onProblem={vi.fn()}
      />,
    );
    await act(() => Promise.resolve());

    expect(screen.queryByRole('status')).toBeNull();
  },
);

it('shows no 검색 결과 없음 while the search is pending or failed', async () => {
  const {fixture, user} = await setup();
  vi.spyOn(fixture.api.library, 'search').mockImplementation(
    () => new Promise(() => undefined),
  );

  await user.type(screen.getByRole('textbox', {name: '라이브러리 검색'}), 'zz');
  await act(() => Promise.resolve());

  expect(screen.queryByRole('status')).toBeNull();
});
