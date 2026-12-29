import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {describe, expect, it, vi} from 'vitest';
import type {
  LibrarySong,
  SongDocument,
} from '@core/schema/services/contentDocuments';
import {readSongDragData, SONG_DRAG_MIME} from '@core/schema/songs/songDrag';
import {
  fixtureSong,
  libraryFixture,
} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {
  FixedObserver,
  setup,
} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';

describe('library panel', () => {
  it('closes the deletion notice when Ctrl Z restores the song', async () => {
    const {fixture, user, onProblem} = await setup();
    const edit = vi.spyOn(fixture.api.content, 'edit');
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(screen.getByRole('menuitem', {name: '삭제'}));
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: '찬송 10'})).toBeNull(),
    );
    expect(edit).toHaveBeenCalledWith({
      type: 'song.delete',
      songId: fixtureSong(1, '찬송 10').song.id,
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const notice = onProblem.mock.calls.at(-1)?.[0];
    expect(notice?.title).toBe('찬송 10 삭제함');
    const close = vi.fn();
    const stop = notice?.subscribeUntilResolved?.(close);
    expect(close).not.toHaveBeenCalled();
    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() =>
      expect(screen.getByRole('option', {name: '찬송 10'})).toBeDefined(),
    );
    expect(close).toHaveBeenCalledOnce();
    stop?.();
    await user.keyboard('{Control>}y{/Control}');
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: '찬송 10'})).toBeNull(),
    );
  });

  it('counts only scores on the score tab and updates the count for a search', async () => {
    const first = fixtureSong(2, '악보 제목');
    const second = fixtureSong(3, '다른 제목');
    const fixture = libraryFixture([
      fixtureSong(1, '곡'),
      {...first, song: {...first.song, score: true}},
      {...second, song: {...second.song, score: true}},
    ]);
    const {user} = await setup(fixture);
    expect(screen.getByText('1개')).toBeDefined();
    await user.click(screen.getByText('악보'));
    await screen.findByText('2개');
    await user.type(
      screen.getByRole('textbox', {name: '라이브러리 검색'}),
      '악보',
    );
    await screen.findByText('1개');
  });

  it('restores a score through the notice action and closes the notice', async () => {
    const score = fixtureSong(2, '악보 제목');
    const fixture = libraryFixture([
      fixtureSong(1, '곡'),
      {...score, song: {...score.song, score: true}},
    ]);
    const {user, onProblem} = await setup(fixture);
    await user.click(screen.getByText('악보'));
    fireEvent.contextMenu(
      await screen.findByRole('option', {name: '악보 제목'}),
    );
    await user.click(screen.getByRole('menuitem', {name: '삭제'}));
    await waitFor(() =>
      expect(onProblem.mock.lastCall?.[0].title).toBe('악보 제목 삭제함'),
    );
    const notice = onProblem.mock.lastCall?.[0];
    const close = vi.fn();
    const stop = notice?.subscribeUntilResolved?.(close);
    expect(notice?.actions?.[0]?.label).toBe('되돌리기');
    await act(async () => notice?.actions?.[0]?.onSelect());
    expect(await screen.findByRole('option', {name: '악보 제목'})).toBeTruthy();
    expect(close).toHaveBeenCalledOnce();
    stop?.();
  });

  it.each([true, false])(
    'keeps the last deletion in the list with a folder present %s',
    async hasFolder => {
      const fixture = libraryFixture([fixtureSong(1, '한 곡')]);
      if (hasFolder) {
        vi.spyOn(fixture.api.library, 'folders').mockResolvedValue(['hymns']);
      }
      const {user} = await setup(fixture);
      const song = screen.getByRole('option', {name: '한 곡'});
      if (hasFolder) await screen.findByRole('option', {name: '찬송가 (접힘)'});
      await user.click(song);
      await user.keyboard('{Delete}');
      const remaining = hasFolder
        ? screen.getByRole('option', {name: '찬송가 (접힘)'})
        : screen.getByRole('listbox', {name: '라이브러리 곡'});
      await waitFor(() => expect(document.activeElement).toBe(remaining));
      if (hasFolder) {
        expect(remaining.getAttribute('aria-selected')).toBe('true');
      }
      await user.keyboard('{Control>}z{/Control}');
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('option', {name: '한 곡'}),
        ),
      );
      await user.keyboard('{Control>}y{/Control}');
      await waitFor(() => expect(document.activeElement).toBe(remaining));
    },
  );

  it('disables deletion of read-only songs', async () => {
    const fixture = libraryFixture([fixtureSong(1, 'Read only')]);
    vi.spyOn(fixture.api.songs, 'list').mockResolvedValue(
      fixture.list().map(song => ({...song, access: 'readOnly'})),
    );
    const {user} = await setup(fixture);
    fireEvent.contextMenu(screen.getByRole('option', {name: 'Read only'}));
    const item = screen.getByRole('menuitem', {name: '삭제'});
    expect(item.getAttribute('aria-disabled')).toBe('true');
    await user.click(item);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('uses the shared song drag payload and a copy operation', async () => {
    const {fixture} = await setup();
    const data = new Map<string, string>();
    const transfer = {
      effectAllowed: 'none',
      setData: (type: string, text: string) => data.set(type, text),
    };
    const row = screen
      .getByRole('option', {name: '찬송 10'})
      .closest('[draggable]');
    if (!row) throw new Error('Missing drag source');
    fireEvent.dragStart(row, {dataTransfer: transfer});
    expect(transfer.effectAllowed).toBe('copy');
    expect(readSongDragData(data.get(SONG_DRAG_MIME) ?? '')).toEqual({
      ok: true,
      value: {kind: 'song', songId: fixture.list()[0]?.id},
    });
  });

  it('keeps selection when releasing a library drag and allows the next click', async () => {
    await setup();
    const row = screen.getByRole('option', {name: '찬송 10'});
    const previous = row.getAttribute('aria-selected');
    fireEvent.dragStart(row, {dataTransfer: {setData: vi.fn()}});
    fireEvent.dragEnd(row);
    fireEvent.click(row, {detail: 1});
    expect(row.getAttribute('aria-selected')).toBe(previous);
    fireEvent.pointerDown(row);
    fireEvent.click(row, {detail: 1});
    expect(row.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a newer pushed list when the initial read finishes late and removes subscriptions', async () => {
    const fixture = libraryFixture();
    let finish: (songs: readonly LibrarySong[]) => void = () => undefined;
    vi.spyOn(fixture.api.songs, 'list').mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const result = render(
      <LibraryPanel
        api={fixture.api}
        onOpenSong={() => undefined}
        onProblem={() => undefined}
      />,
    );
    const newer = fixture
      .list()
      .map(song => ({...song, title: `New ${song.title}`}));
    act(() => fixture.pushList(newer));
    await act(async () => finish(fixture.list()));
    expect(screen.getByRole('option', {name: 'New 찬송 10'})).toBeDefined();
    result.unmount();
    expect(fixture.listListeners.size).toBe(0);
    expect(fixture.songListeners.size).toBe(0);
    expect(
      FixedObserver.instances.every(
        observer => observer.disconnect.mock.calls.length > 0,
      ),
    ).toBe(true);
  });

  it('does not open a song that is removed during its document lookup', async () => {
    const fixture = libraryFixture();
    let finish: (document: SongDocument | null) => void = () => undefined;
    vi.spyOn(fixture.api.songs, 'get').mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        }),
    );
    const {onOpenSong, user} = await setup(fixture);
    const original = fixtureSong(1, '찬송 10');
    await user.dblClick(screen.getByRole('option', {name: '찬송 10'}));
    act(() =>
      fixture.pushList(
        fixture.list().filter(song => song.id !== original.song.id),
      ),
    );
    await act(async () => finish(original));
    expect(onOpenSong).not.toHaveBeenCalled();
  });

  it('virtualizes 3000 rows and navigates to the offscreen final row', async () => {
    const fixture = libraryFixture(
      Array.from({length: 3000}, (_, index) =>
        fixtureSong(index, `곡 ${index}`),
      ),
    );
    await setup(fixture);
    expect(screen.getAllByRole('option').length).toBeLessThan(30);
    fireEvent.keyDown(screen.getByRole('option', {name: '곡 0'}), {key: 'End'});
    const last = await screen.findByRole('option', {name: '곡 2999'});
    expect(document.activeElement).toBe(last);
    expect(screen.getByText('3000개')).toBeDefined();
  });
});
