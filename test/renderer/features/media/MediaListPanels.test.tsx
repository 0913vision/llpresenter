import type {Notice} from '@renderer/ui/popups/notices';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {
  AudioListsPanel,
  MediaListsPanel,
} from '@renderer/features/media/MediaListPanels';
import {MediaView} from '@renderer/features/media/tiles/MediaView';
import {MediaViewProvider} from '@renderer/features/media/MediaViewProvider';
import {
  audioPlaylistId,
  mediaDocument,
  mediaFixture,
  mediaId,
  mediaItem,
  playlistId,
} from '@fixtures/renderer/features/media/mediaTesting';

const LISTS = {
  playlists: [
    {id: playlistId(1), name: 'Backgrounds', items: [mediaId(2)]},
    {id: playlistId(2), name: '', items: []},
  ],
  audioPlaylists: [
    {id: audioPlaylistId(1), name: 'Hymns', items: [mediaId(3)], loop: true},
  ],
};

function setup(
  document = mediaDocument(
    [
      mediaItem(1, {name: 'Dawn'}),
      mediaItem(2, {name: 'Waves'}),
      mediaItem(3, {name: 'Hymn', kind: 'audio', file: 'hymn.mp3'}),
    ],
    1,
    LISTS,
  ),
  fixture = mediaFixture(document),
  onProblem = vi.fn<(notice: Notice) => void>(),
) {
  window.llp = fixture.api;
  onTestFinished(() => {
    delete window.llp;
  });
  render(
    <MediaViewProvider api={fixture.api} onProblem={onProblem}>
      <MediaListsPanel />
      <AudioListsPanel />
      <MediaView onProblem={vi.fn()} />
    </MediaViewProvider>,
  );
  return fixture;
}

async function row(list: string, name: RegExp | string): Promise<HTMLElement> {
  return within(screen.getByRole('listbox', {name: list})).findByRole(
    'option',
    {name},
  );
}

describe('media list panels', () => {
  it('keeps the current folder, focuses the next tile and dismisses the move notice on undo', async () => {
    const first = mediaItem(1, {name: 'Dawn', file: 'A/Dawn.png'});
    const next = mediaItem(2, {name: 'Waves', file: 'A/Waves.png'});
    const initial = {...mediaDocument([first, next]), folders: ['A', 'B']};
    const fixture = mediaFixture(initial);
    const report = vi.fn<(notice: Notice) => void>();
    setup(initial, fixture, report);
    fixture.edit.mockImplementation(async change => {
      const undo =
        change.type === 'media.folder' && change.command.kind === 'replay';
      const revision = undo ? 3 : 2;
      fixture.pushDocument({
        ...initial,
        revision,
        value: {
          ...initial.value,
          items: [undo ? first : {...first, file: 'B/Dawn.png'}, next],
        },
      });
      return {ok: true, value: {id: mediaId(1), revision}};
    });
    fireEvent.click(await row('미디어 목록', 'A'));
    fireEvent.contextMenu(await row('A', 'Dawn'));
    fireEvent.click(screen.getByRole('menuitem', {name: '폴더로 옮기기'}));
    fireEvent.click(await screen.findByRole('menuitem', {name: 'B'}));
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: 'Waves'}),
      ),
    );
    expect((await row('미디어 목록', 'A')).getAttribute('aria-selected')).toBe(
      'true',
    );
    const notice = report.mock.calls[0]?.[0];
    const close = vi.fn();
    const unsubscribe = notice?.subscribeUntilResolved?.(close);
    expect(notice?.actions?.[0]?.label).toBe('되돌리기');
    await act(async () => {
      notice?.actions?.[0]?.onSelect();
    });
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
    unsubscribe?.();
  });

  it('offers folder creation from the plus menu and protects occupied folders', async () => {
    const fixture = setup({
      ...mediaDocument([]),
      folders: ['Pictures'],
      occupied: ['Pictures'],
    });
    fireEvent.contextMenu(await row('미디어 목록', 'Pictures'));
    expect(
      screen
        .getByRole('menuitem', {name: '삭제'})
        .getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.keyDown(screen.getByRole('menu'), {key: 'Escape'});
    fireEvent.click(screen.getByRole('button', {name: '미디어 추가'}));
    expect(fixture.edit).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('menuitem', {name: '새 폴더'}));
    await vi.waitFor(() =>
      expect(fixture.edit).toHaveBeenCalledWith({
        type: 'media.folder',
        baseRevision: 1,
        command: {kind: 'create', parent: ''},
      }),
    );
  });
  it('passes F2 through a folder and starts renaming with Enter', async () => {
    setup({...mediaDocument([]), folders: ['Pictures']});
    const folder = await row('미디어 목록', 'Pictures');
    folder.focus();
    const mockBubble = vi.fn();
    document.addEventListener('keydown', mockBubble, {once: true});
    expect(fireEvent.keyDown(folder, {key: 'F2', code: 'F2'})).toBe(true);
    expect(mockBubble).toHaveBeenCalledOnce();
    expect(screen.queryByRole('textbox', {name: 'Pictures 이름'})).toBeNull();
    fireEvent.keyDown(folder, {key: 'Enter'});
    expect(
      await screen.findByRole('textbox', {name: 'Pictures 이름'}),
    ).toBeTruthy();
  });

  it('shows direct counts, opens a child and chooses its folder for imports', async () => {
    const fixture = setup({
      ...mediaDocument([
        mediaItem(1, {name: 'Dawn', file: 'Set 2/Dawn.mp4'}),
        mediaItem(2, {name: 'Waves', file: 'Set 2/Child/Waves.mp4'}),
        mediaItem(3, {
          name: 'Hidden',
          file: 'Set 2/hidden.png',
          internal: true,
        }),
      ]),
      folders: ['Set 10', 'Set 2', 'Set 2/Child'],
    });
    const parent = await row('미디어 목록', 'Set 2');
    expect(
      parent.parentElement?.nextElementSibling
        ?.querySelector('[data-value]')
        ?.getAttribute('data-value'),
    ).toBe('folder:Set 10');
    expect(parent.textContent).toContain('1');
    expect((await row('미디어 목록', 'Set 10')).textContent).toContain('0');
    expect(screen.queryByRole('option', {name: 'Child'})).toBeNull();
    fireEvent.click(parent);
    expect(screen.getByRole('option', {name: 'Dawn'})).toBeTruthy();
    expect(screen.queryByRole('option', {name: 'Waves'})).toBeNull();
    fireEvent.click(screen.getByRole('button', {name: 'Set 2 펼치기'}));
    const child = await row('미디어 목록', 'Child');
    fireEvent.click(child);
    expect(screen.getByRole('option', {name: 'Waves'})).toBeTruthy();
    expect(screen.queryByRole('option', {name: 'Dawn'})).toBeNull();
    const imported = fixture.importFiles;
    fireEvent.click(screen.getByRole('button', {name: '가져오기…'}));
    await vi.waitFor(() =>
      expect(imported).toHaveBeenCalledWith({
        source: {kind: 'dialog'},
        playlist: null,
        folder: 'Set 2/Child',
      }),
    );
    const reveal = vi.fn();
    fixture.api.media.revealFolder = reveal;
    fireEvent.contextMenu(child);
    fireEvent.click(screen.getByRole('menuitem', {name: '파일 위치 열기'}));
    expect(reveal).toHaveBeenCalledWith({folder: 'Set 2/Child'});
  });

  it.each([
    {list: '미디어 목록', name: 'Backgrounds', key: 'ContextMenu'},
    {list: '미디어 목록', name: 'Backgrounds', key: 'F10'},
    {list: '오디오 재생목록', name: 'Hymns', key: 'ContextMenu'},
    {list: '오디오 재생목록', name: 'Hymns', key: 'F10'},
  ])(
    'selects the $list target with $key and restores focus after its menu',
    async ({list, name, key}) => {
      const {edit} = setup();
      const opener = await row(list, new RegExp(name));
      act(() => opener.focus());
      fireEvent.keyDown(opener, {key, shiftKey: key === 'F10'});
      const menu = screen.getByRole('menu', {name: '재생목록 메뉴'});
      expect(opener.getAttribute('aria-selected')).toBe('true');
      expect(edit).not.toHaveBeenCalled();
      fireEvent.keyDown(menu, {key: 'Escape'});
      expect(screen.queryByRole('menu')).toBeNull();
      expect(document.activeElement).toBe(opener);
    },
  );

  afterEach(resetTooltips);

  it.each([
    {kind: 'media', list: '미디어 목록', name: 'Backgrounds', entry: 'pointer'},
    {
      kind: 'media',
      list: '미디어 목록',
      name: 'Backgrounds',
      entry: 'keyboard',
    },
    {kind: 'audio', list: '오디오 재생목록', name: 'Hymns', entry: 'pointer'},
    {kind: 'audio', list: '오디오 재생목록', name: 'Hymns', entry: 'keyboard'},
  ] as const)(
    'keeps the focused $kind rename field after $entry menu cleanup',
    async ({kind, list, name, entry}) => {
      const {edit} = setup();
      const scrollIntoView = HTMLElement.prototype.scrollIntoView;
      HTMLElement.prototype.scrollIntoView = vi.fn();
      onTestFinished(() => {
        HTMLElement.prototype.scrollIntoView = scrollIntoView;
      });
      const opener = await row(list, new RegExp(name));
      act(() => opener.focus());
      if (entry === 'pointer') {
        fireEvent.contextMenu(opener, {clientX: 50, clientY: 50});
      } else fireEvent.keyDown(opener, {key: 'ContextMenu'});
      const command = await screen.findByRole('menuitem', {
        name: '이름 바꾸기',
      });
      if (entry === 'pointer') fireEvent.click(command);
      else {
        // NOTE(0913vision): A key opens the menu on its first row that can
        // run, so the keys move on until 이름 바꾸기 is the pointed row.
        const menu = screen.getByRole('menu');
        for (
          let step = 0;
          step < 10 &&
          menu.getAttribute('aria-activedescendant') !== command.id;
          step++
        ) {
          fireEvent.keyDown(menu, {key: 'ArrowDown'});
        }
        fireEvent.keyDown(command, {key: 'Enter'});
      }
      const field = await screen.findByRole('textbox', {name: `${name} 이름`});
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
      });
      expect(document.activeElement).toBe(field);
      expect(field.isConnected).toBe(true);
      expect(edit).not.toHaveBeenCalled();
      fireEvent.keyDown(field, {key: 'ContextMenu'});
      expect(screen.queryByRole('menu')).toBeNull();
      fireEvent.change(field, {target: {value: 'Invented revised list'}});
      fireEvent.keyDown(field, {key: 'Enter'});
      await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
      expect(edit).toHaveBeenCalledWith({
        type: 'media.playlist.update',
        baseRevision: 1,
        playlist: {
          kind,
          value:
            kind === 'media'
              ? {
                  id: playlistId(1),
                  name: 'Invented revised list',
                  items: [mediaId(2)],
                }
              : {
                  id: audioPlaylistId(1),
                  name: 'Invented revised list',
                  items: [mediaId(3)],
                  loop: true,
                },
        },
      });
    },
  );

  it.each([
    ['미디어 목록', 'Backgrounds'],
    ['오디오 재생목록', 'Hymns'],
  ])(
    'cancels an existing name in %s after focus restoration (%s)',
    async (list, name) => {
      const {edit} = setup();
      const opener = await row(list, new RegExp(name));
      act(() => opener.focus());
      fireEvent.contextMenu(opener);
      fireEvent.click(
        await screen.findByRole('menuitem', {name: '이름 바꾸기'}),
      );
      const field = await screen.findByRole('textbox', {name: `${name} 이름`});
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, {target: {value: 'Invented cancelled name'}});
      fireEvent.keyDown(field, {key: 'Escape'});
      expect(edit).not.toHaveBeenCalled();
      expect(screen.queryByRole('textbox', {name: `${name} 이름`})).toBeNull();
      expect(await row(list, new RegExp(name))).toBeDefined();
    },
  );

  it.each(['미디어 추가', '새 오디오 재생목록'])(
    'explains why %s is unavailable while loading',
    async name => {
      const document = mediaDocument([]);
      const fixture = mediaFixture(document);
      vi.spyOn(fixture.api.media, 'get').mockReturnValue(
        new Promise(() => undefined),
      );
      setup(document, fixture);
      const button = screen.getByRole('button', {name});
      expect(button.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(button);
      expect(fixture.edit).not.toHaveBeenCalled();
      expect((await hoverForTooltip(button))?.textContent).toBe(
        '미디어 불러오는 중',
      );
    },
  );

  it.each(['미디어 추가', '새 오디오 재생목록'])(
    'explains why %s is unavailable for a read-only list',
    async name => {
      setup({...mediaDocument([], 1), access: 'readOnly'});
      await row('미디어 목록', /모든 미디어/);
      const button = screen.getByRole('button', {name});
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect((await hoverForTooltip(button))?.textContent).toBe(
        '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
      );
    },
  );

  it.each(['미디어 추가', '새 오디오 재생목록'])(
    'explains why %s is unavailable while creating and enables it after completion',
    async name => {
      const {edit} = setup();
      let finish: () => void = () => undefined;
      edit.mockReturnValue(
        new Promise(resolve => {
          finish = () => resolve({ok: true, value: null});
        }),
      );
      await row('미디어 목록', /모든 미디어/);
      const button = screen.getByRole('button', {name});
      fireEvent.click(button);
      if (name === '미디어 추가') {
        fireEvent.click(
          await screen.findByRole('menuitem', {name: '새 재생목록'}),
        );
      }
      fireEvent.click(button);
      expect(edit).toHaveBeenCalledOnce();
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect((await hoverForTooltip(button))?.textContent).toBe(
        '재생목록 만드는 중',
      );
      await act(async () => {
        finish();
      });
      expect(button.getAttribute('aria-disabled')).toBeNull();
      resetTooltips();
      expect((await hoverForTooltip(button))?.textContent).toBe(name);
    },
  );
  it('lists 모든 미디어, the playlists, and the audio playlists with their counts', async () => {
    setup();
    const all = await row('미디어 목록', /모든 미디어/);
    expect(all.textContent).toContain('3');
    expect(all.getAttribute('aria-selected')).toBe('true');
    expect((await row('미디어 목록', /Backgrounds/)).textContent).toContain(
      '1',
    );
    expect(
      (await row('미디어 목록', /이름 없는 재생목록/)).textContent,
    ).toContain('0');
    expect((await row('오디오 재생목록', /Hymns/)).textContent).toContain('1');
  });

  it('shows the chosen playlist in the grid and imports into it', async () => {
    const {importFiles} = setup();
    fireEvent.click(await row('미디어 목록', /Backgrounds/));
    const grid = await screen.findByRole('listbox', {name: 'Backgrounds'});
    expect(
      within(grid)
        .getAllByRole('option')
        .map(option => option.getAttribute('aria-label')),
    ).toEqual(['Waves']);
    fireEvent.click(screen.getByRole('button', {name: '가져오기…'}));
    expect(importFiles).toHaveBeenCalledWith({
      source: {kind: 'dialog'},
      playlist: {kind: 'media', id: playlistId(1)},
    });
    fireEvent.click(await row('오디오 재생목록', /Hymns/));
    expect(
      (await row('미디어 목록', /Backgrounds/)).getAttribute('aria-selected'),
    ).toBe('false');
    expect(await screen.findByRole('listbox', {name: 'Hymns'})).toBeDefined();
  });

  it('adds a playlist with 새 재생목록 and shows it once the list has it', async () => {
    const {edit, pushDocument} = setup();
    edit.mockResolvedValue({ok: true, value: {id: playlistId(3), revision: 2}});
    await row('미디어 목록', /모든 미디어/);
    fireEvent.click(screen.getByRole('button', {name: '미디어 추가'}));
    fireEvent.click(await screen.findByRole('menuitem', {name: '새 재생목록'}));
    expect(edit).toHaveBeenCalledWith({
      type: 'media.playlist.create',
      kind: 'media',
    });
    act(() => {
      pushDocument(
        mediaDocument([mediaItem(1, {name: 'Dawn'})], 2, {
          playlists: [{id: playlistId(3), name: '새 재생목록', items: []}],
        }),
      );
    });
    expect(
      (await row('미디어 목록', /새 재생목록/)).getAttribute('aria-selected'),
    ).toBe('true');
    expect(
      await screen.findByRole('listbox', {name: '새 재생목록'}),
    ).toBeDefined();
  });

  it('can add no playlist to a list a newer version wrote', async () => {
    const {edit} = setup({...mediaDocument([], 1), access: 'readOnly'});
    await row('미디어 목록', /모든 미디어/);
    for (const name of ['미디어 추가', '새 오디오 재생목록']) {
      const button = screen.getByRole('button', {name});
      expect(button.getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(button);
    }
    expect(edit).not.toHaveBeenCalled();
  });

  it('renames a playlist in its row from its menu', async () => {
    const {edit} = setup();
    fireEvent.contextMenu(await row('미디어 목록', /Backgrounds/));
    fireEvent.click(await screen.findByRole('menuitem', {name: '이름 바꾸기'}));
    const field = await screen.findByRole('textbox', {
      name: 'Backgrounds 이름',
    });
    fireEvent.change(field, {target: {value: 'Morning'}});
    fireEvent.keyDown(field, {key: 'Enter'});
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledWith({
        type: 'media.playlist.update',
        playlist: {
          kind: 'media',
          value: {id: playlistId(1), name: 'Morning', items: [mediaId(2)]},
        },
        baseRevision: 1,
      }),
    );
    await vi.waitFor(() =>
      expect(
        screen.queryByRole('textbox', {name: 'Backgrounds 이름'}),
      ).toBeNull(),
    );
  });

  it('copies a media playlist and an audio playlist from their menus', async () => {
    const {edit} = setup();
    fireEvent.contextMenu(await row('오디오 재생목록', /Hymns/));
    fireEvent.click(await screen.findByRole('menuitem', {name: '복제'}));
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledWith({
        type: 'media.playlist.duplicate',
        playlist: {kind: 'audio', id: audioPlaylistId(1)},
      }),
    );
  });

  it('deletes an audio playlist without asking', async () => {
    const {edit} = setup();
    fireEvent.contextMenu(await row('오디오 재생목록', /Hymns/));
    fireEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledWith({
        type: 'media.playlist.delete',
        playlist: {kind: 'audio', id: audioPlaylistId(1)},
      }),
    );
  });

  it.each([
    ['one item', /Backgrounds/],
    ['no item', /이름 없는 재생목록/],
  ])('deletes a playlist with %s without asking', async (_name, playlist) => {
    const {edit} = setup();
    fireEvent.contextMenu(await row('미디어 목록', playlist));
    fireEvent.click(await screen.findByRole('menuitem', {name: '삭제'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
  });

  it('names a new playlist in its row', async () => {
    const {edit, pushDocument} = setup();
    edit.mockResolvedValue({ok: true, value: {id: playlistId(3), revision: 2}});
    await row('미디어 목록', /모든 미디어/);
    fireEvent.click(screen.getByRole('button', {name: '미디어 추가'}));
    fireEvent.click(await screen.findByRole('menuitem', {name: '새 재생목록'}));
    await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
    act(() => {
      pushDocument(
        mediaDocument([], 2, {
          playlists: [{id: playlistId(3), name: '새 재생목록', items: []}],
        }),
      );
    });
    const field = await screen.findByRole('textbox', {
      name: '새 재생목록 이름',
    });
    expect(document.activeElement).toBe(field);
  });

  it.each(['Enter', 'Escape'])(
    'returns focus to the new audio playlist row after %s',
    async key => {
      const {edit, pushDocument} = setup();
      const id = audioPlaylistId(2);
      const playlist = {id, name: 'New', items: [], loop: false};
      edit.mockResolvedValueOnce({ok: true, value: {id, revision: 2}});
      await row('오디오 재생목록', /Hymns/);
      fireEvent.click(screen.getByRole('button', {name: '새 오디오 재생목록'}));
      await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
      act(() =>
        pushDocument(mediaDocument([], 2, {audioPlaylists: [playlist]})),
      );
      const field = await screen.findByRole('textbox', {name: 'New 이름'});
      expect(document.activeElement).toBe(field);
      edit.mockImplementationOnce(async () => {
        pushDocument(
          mediaDocument([], 3, {
            audioPlaylists: [{...playlist, name: 'Music'}],
          }),
        );
        return {ok: true, value: {id, revision: 3}};
      });
      fireEvent.change(field, {target: {value: 'Music'}});
      fireEvent.keyDown(field, {key});
      await vi.waitFor(() =>
        expect(screen.queryByRole('textbox', {name: 'New 이름'})).toBeNull(),
      );
      const selected = await row(
        '오디오 재생목록',
        key === 'Enter' ? /Music/ : /New/,
      );
      expect(document.activeElement).toBe(selected);
      expect(edit).toHaveBeenCalledTimes(key === 'Enter' ? 2 : 1);
    },
  );

  it('offers a new root folder on 모든 미디어', async () => {
    setup();
    fireEvent.contextMenu(await row('미디어 목록', /모든 미디어/));
    expect(
      screen
        .getByRole('menuitem', {name: '새 폴더'})
        .getAttribute('aria-disabled'),
    ).not.toBe('true');
  });

  it('takes media out of the chosen playlist from its tile', async () => {
    const {edit} = setup();
    fireEvent.click(await row('미디어 목록', /Backgrounds/));
    const grid = await screen.findByRole('listbox', {name: 'Backgrounds'});
    fireEvent.contextMenu(within(grid).getByRole('option', {name: 'Waves'}));
    expect(
      screen
        .getAllByRole('menuitem')
        .filter(item => item.getAttribute('aria-disabled') !== 'true')
        .map(item => item.textContent),
    ).toEqual([
      '출력',
      '속성',
      '맞춤',
      '끝나면',
      '이름 바꾸기…',
      '복제',
      '파일 위치 열기',
      '재생목록에서 빼기',
      '삭제',
    ]);
    fireEvent.click(screen.getByRole('menuitem', {name: '재생목록에서 빼기'}));
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledWith({
        type: 'media.playlist.update',
        playlist: {
          kind: 'media',
          value: {id: playlistId(1), name: 'Backgrounds', items: []},
        },
        baseRevision: 1,
      }),
    );
  });
});
