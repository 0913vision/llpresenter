import {windowCommandLabels} from '@renderer/ui/keys/windowCommandLabels';
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {hoverForTooltip} from '@fixtures/renderer/ui/tooltipTesting';
import type {Notice} from '@renderer/ui/popups/notices';
import {
  fixtureSong,
  libraryFixture,
} from '@fixtures/renderer/features/songs/library/libraryFixture';
import {LibraryPanel} from '@renderer/features/songs/library/LibraryPanel';
import {closeSongDraft, openSongDraft} from '@renderer/features/songs/draft';
import {pastDocument} from '@fixtures/core/serviceList';
import {applyService} from '@renderer/session/show/show';
import {sampleService} from '@fixtures/renderer/session/sampleService';
import {setup} from '@fixtures/renderer/features/songs/library/libraryPanelFixtures';

describe('library panel', () => {
  it.each([{key: 'ContextMenu'}, {key: 'F10', shiftKey: true}])(
    'selects the focused song for $key without opening its editor',
    async key => {
      const {onOpenSong} = await setup();
      const opener = screen.getByRole('option', {name: '찬송 10'});
      act(() => opener.focus());
      fireEvent.keyDown(opener, key);
      const menu = screen.getByRole('menu', {name: '곡 메뉴'});
      expect(onOpenSong).not.toHaveBeenCalled();
      expect(opener.getAttribute('aria-selected')).toBe('true');
      fireEvent.keyDown(menu, {key: 'Escape'});
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(opener);
    },
  );

  it('opens the right-clicked song in the preparation editor', async () => {
    const {onOpenSong, user} = await setup();
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    expect(onOpenSong).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole('menuitem', {name: windowCommandLabels.editSong}),
    );
    await waitFor(() =>
      expect(onOpenSong).toHaveBeenCalledWith({
        document: fixtureSong(1, '찬송 10'),
        focusTitle: false,
      }),
    );
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('explains how to choose another song when the selected song is gone', async () => {
    const fixture = libraryFixture();
    vi.spyOn(fixture.api.songs, 'get').mockResolvedValue(null);
    const {onOpenSong, onProblem, user} = await setup(fixture);
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(
      screen.getByRole('menuitem', {name: windowCommandLabels.editSong}),
    );
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '곡을 열지 못했습니다.',
          meta: [
            '선택한 곡이 라이브러리에 없습니다. 라이브러리에서 다시 고르십시오.',
          ],
        }),
      ),
    );
    expect(onOpenSong).not.toHaveBeenCalled();
  });

  it.each([
    {readOnly: false, reason: '열린 예배가 없습니다. 예배를 먼저 여십시오.'},
    {readOnly: true, reason: '새 버전의 파일이라 바꿀 수 없습니다.'},
  ])('disables adding a library song: $reason', async ({readOnly, reason}) => {
    if (readOnly) applyService({...sampleService, readOnly: true});
    const fixture = libraryFixture();
    const edit = vi.spyOn(fixture.api.content, 'edit');
    const {user} = await setup(fixture);
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    const add = screen.getByRole('menuitem', {name: '예배 순서에 추가'});
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(add.hasAttribute('aria-haspopup')).toBe(false);
    await user.click(add);
    expect(edit).not.toHaveBeenCalled();
    expect((await hoverForTooltip(add))?.textContent).toBe(reason);
  });

  it('reports a failed append without changing the open editor', async () => {
    applyService({
      ...sampleService,
      id: pastDocument.service.id,
      rows: [],
      tiles: {},
    });
    const fixture = libraryFixture();
    vi.spyOn(fixture.api.services, 'get').mockRejectedValue(
      new Error('Read failed'),
    );
    const {user, onProblem, onOpenSong} = await setup(fixture);
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(screen.getByRole('menuitem', {name: '예배 순서에 추가'}));
    await waitFor(() =>
      expect(onProblem).toHaveBeenCalledWith(
        expect.objectContaining({
          key: 'library:append',
          title: '예배 순서에 항목을 추가하지 못했습니다.',
        }),
      ),
    );
    expect(onOpenSong).not.toHaveBeenCalled();
  });

  it('starts ArrowDown at the first row when nothing is selected', async () => {
    const {onOpenSong} = await setup();
    fireEvent.keyDown(screen.getByRole('listbox', {name: '라이브러리 곡'}), {
      key: 'ArrowDown',
    });
    const first = screen.getByRole('option', {name: '만복의 근원 하나님'});
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(first);
    expect(onOpenSong).not.toHaveBeenCalled();
    fireEvent.keyDown(first, {key: 'Enter', ctrlKey: true});
    await waitFor(() =>
      expect(onOpenSong).toHaveBeenCalledWith({
        document: fixtureSong(2, '만복의 근원 하나님'),
        focusTitle: false,
      }),
    );
  });

  it('opens a song on double click', async () => {
    const {onOpenSong} = await setup();
    fireEvent.doubleClick(screen.getByRole('option', {name: '찬송 10'}));
    await waitFor(() => expect(onOpenSong).toHaveBeenCalledOnce());
  });

  it.each([false, true])(
    'copies the focused song with Ctrl D with shift=%s',
    async shiftKey => {
      const {user} = await setup();
      const song = screen.getByRole('option', {name: '찬송 10'});
      act(() => song.focus());
      fireEvent.keyDown(song, {
        key: 'd',
        code: 'KeyD',
        ctrlKey: true,
        shiftKey,
      });
      expect(
        await screen.findByRole('option', {name: '찬송 10 복사본'}),
      ).toBeTruthy();
      if (shiftKey) await user.keyboard('{Escape}');
      await user.keyboard('{Control>}z{/Control}');
      await waitFor(() => {
        expect(
          screen.queryByRole('option', {name: '찬송 10 복사본'}),
        ).toBeNull();
        expect(song.getAttribute('aria-selected')).toBe('true');
        expect(document.activeElement).toBe(song);
      });
      await user.keyboard('{Control>}y{/Control}');
      expect(
        await screen.findByRole('option', {name: '찬송 10 복사본'}),
      ).toBeTruthy();
    },
  );

  it('deletes the focused song with Delete in 준비 and 라이브러리, as the row menu does', async () => {
    document.body.dataset['workspaceLayout'] = 'prep';
    onTestFinished(() => {
      delete document.body.dataset['workspaceLayout'];
    });
    await setup();
    const song = screen.getByRole('option', {name: '찬송 10'});
    act(() => song.focus());
    const rows = screen.getAllByRole('option');
    const next = rows[rows.indexOf(song) + 1] ?? rows[rows.indexOf(song) - 1];
    fireEvent.keyDown(song, {key: 'Delete', code: 'Delete'});
    await waitFor(() => {
      expect(screen.queryByRole('option', {name: '찬송 10'})).toBeNull();
      expect(next?.getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(next);
    });
  });

  it('hands deletion failures to the host without a reload action', async () => {
    const {fixture, user, onProblem} = await setup();
    vi.spyOn(fixture.api.content, 'edit').mockRejectedValue(
      new Error('Delete failed'),
    );
    fireEvent.contextMenu(screen.getByRole('option', {name: '찬송 10'}));
    await user.click(screen.getByRole('menuitem', {name: '삭제'}));
    await waitFor(() => expect(onProblem).toHaveBeenCalled());
    expect(onProblem.mock.lastCall?.[0]).toMatchObject({
      key: 'library:delete',
      title: '곡을 삭제하지 못했습니다.',
    });
    expect(onProblem.mock.lastCall?.[0]?.actions).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('hands a failed load and its retry action to the host without mounting a stack', async () => {
    const fixture = libraryFixture();
    vi.spyOn(fixture.api.songs, 'list').mockRejectedValueOnce(
      new Error('Read failed'),
    );
    const onProblem = vi.fn<(notice: Notice) => void>();
    render(
      <LibraryPanel
        api={fixture.api}
        onOpenSong={() => undefined}
        onProblem={onProblem}
      />,
    );
    await waitFor(() => expect(onProblem).toHaveBeenCalledTimes(1));
    const notice = onProblem.mock.lastCall?.[0];
    expect(notice).toMatchObject({
      key: 'library:load',
      title: '라이브러리를 불러오지 못했습니다.',
    });
    expect(screen.queryByRole('alert')).toBeNull();
    const action = notice?.actions?.[0];
    if (!action) throw new Error('Missing host retry action');
    expect(action.label).toBe('다시 불러오기');
    act(() => action.onSelect());
    await screen.findByRole('option', {name: '찬송 10'});
    expect(onProblem).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate creation while an edit is pending and reports its failure', async () => {
    const fixture = libraryFixture();
    let reject: (error: Error) => void = () => undefined;
    const edit = vi.spyOn(fixture.api.content, 'edit').mockImplementation(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    const {user, onOpenSong, onProblem} = await setup(fixture);
    const add = screen.getByRole('button', {name: '추가'});
    await user.click(add);
    await user.click(screen.getByRole('menuitem', {name: '새 곡'}));
    await user.click(add);
    expect(
      screen
        .getByRole('menuitem', {name: '새 곡'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    expect(edit).toHaveBeenCalledTimes(1);
    await act(async () => reject(new Error('Create failed')));
    expect(onProblem.mock.lastCall?.[0]).toMatchObject({
      key: 'library:create',
      title: '새 곡을 만들지 못했습니다.',
    });
    expect(onProblem.mock.lastCall?.[0]?.actions).toBeUndefined();
    expect(
      screen
        .getByRole('menuitem', {name: '새 곡'})
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
    expect(onOpenSong).not.toHaveBeenCalled();
  });
});

describe('library panel in 라이브러리', () => {
  it('chooses the song the editor has open, however it was opened', async () => {
    const fixture = libraryFixture();
    render(
      <LibraryPanel
        api={fixture.api}
        navigating
        onOpenSong={vi.fn()}
        onProblem={vi.fn()}
      />,
    );
    await screen.findAllByRole('option');
    onTestFinished(closeSongDraft);
    act(() => openSongDraft(fixtureSong(1, '찬송 10')));
    await waitFor(() =>
      expect(
        screen
          .getByRole('option', {name: '찬송 10'})
          .getAttribute('aria-selected'),
      ).toBe('true'),
    );
    act(closeSongDraft);
    await waitFor(() =>
      expect(
        screen
          .getByRole('option', {name: '찬송 10'})
          .getAttribute('aria-selected'),
      ).toBe('false'),
    );
  });
});

it.each([
  {code: 'ArrowUp', shiftKey: false, from: 2, to: 1},
  {code: 'ArrowDown', shiftKey: false, from: 0, to: 1},
  {code: 'ArrowUp', shiftKey: true, from: 2, to: 0},
  {code: 'ArrowDown', shiftKey: true, from: 0, to: 2},
])(
  'moves the focused library row with $code and shift=$shiftKey',
  async ({code, shiftKey, from, to}) => {
    await setup();
    const rows = () => screen.getAllByRole('option');
    const original = rows();
    const row = original[from];
    if (!row) throw new Error('Missing row');
    act(() => row.focus());
    fireEvent.keyDown(row, {key: code, code, ctrlKey: true, shiftKey});
    expect(rows()[to]).toBe(row);
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, {key: 'z', code: 'KeyZ', ctrlKey: true});
    await waitFor(() => expect(rows()).toEqual(original));
  },
);
