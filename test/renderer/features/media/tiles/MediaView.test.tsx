import {
  startOpenServiceSync,
  undoService,
  useOpenService,
} from '@renderer/session/service/openService';
import {isItemOfKind} from '@core/schema/services/service';
import {MEDIA_LIMITS} from '@core/schema/media/mediaList';
import {WorkspaceNavigation} from '@renderer/platform/WorkspaceNavigation';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
  hoverForTooltip,
  resetTooltips,
} from '@fixtures/renderer/ui/tooltipTesting';
import {thumbnailSrc} from '@contracts/ipc/thumbnailRevisions';
import {
  mediaDocument,
  mediaFixture,
  mediaId,
  mediaItem,
  playlistId,
  audioPlaylistId,
} from '@fixtures/renderer/features/media/mediaTesting';
import {MediaView} from '@renderer/features/media/tiles/MediaView';
import {
  MediaViewProvider,
  useMediaView,
} from '@renderer/features/media/MediaViewProvider';
import type {MediaListChoice} from '@renderer/features/media/mediaEntries';
import type {
  MediaDocument,
  MediaImportResult,
} from '@core/schema/media/mediaEdit';
import {useShow} from '@renderer/session/show/showStore';
import * as mediaMenus from '@renderer/features/media/tiles/mediaMenuEntries';
import {
  itemFixture,
  fixtureItems,
  fixtureServiceId,
} from '@fixtures/renderer/features/service/items/itemFixture';
import {
  INITIAL_ROWS,
  OVERSCAN_ROWS,
} from '@renderer/features/media/tiles/VirtualMediaGrid';
import {DEFAULT_MEDIA_COLUMNS} from '@renderer/features/media/tiles/useMediaLayout';

function ChoiceButton({choice}: {readonly choice: MediaListChoice}) {
  const {choose} = useMediaView();
  return <button onClick={() => choose(choice)}>Choose list</button>;
}

function setup(
  fixture = mediaFixture(
    mediaDocument([
      mediaItem(1, {name: 'Dawn', size: 1024}),
      mediaItem(2, {
        name: 'Notice',
        kind: 'image',
        file: 'notice.png',
        size: 1024,
      }),
      mediaItem(3, {name: 'Hymn', kind: 'audio', file: 'hymn.mp3', size: 1024}),
    ]),
  ),
  choice?: MediaListChoice,
  workspace: 'show' | 'prep' = 'prep',
) {
  const problems = vi.fn();
  const navigate = vi.fn();
  window.llp = fixture.api;
  onTestFinished(startOpenServiceSync());
  onTestFinished(() => {
    delete window.llp;
  });
  render(
    <WorkspaceNavigation value={navigate}>
      <MediaViewProvider api={fixture.api} onProblem={problems}>
        {choice !== undefined && <ChoiceButton choice={choice} />}
        <div
          data-workspace-layout={workspace === 'show' ? workspace : undefined}
        >
          <MediaView workspace={workspace} onProblem={problems} />
        </div>
      </MediaViewProvider>
    </WorkspaceNavigation>,
  );
  return {...fixture, problems, navigate};
}

async function tile(name: string): Promise<HTMLElement> {
  const grid = screen.getByRole('listbox', {name: '모든 미디어'});
  return within(grid).findByRole('option', {name});
}

describe('media view', () => {
  it('reads the media folder again with 새로 고침, as Explorer does, and says so when it cannot', async () => {
    const f = setup();
    await tile('Dawn');
    let finish = (): void => undefined;
    const refresh = vi
      .spyOn(f.api.media, 'refresh')
      .mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finish = () => resolve(true);
          }),
      )
      .mockRejectedValueOnce(new Error('Invented failure'));
    const button = screen.getByRole('button', {name: '새로 고침'});
    await userEvent.click(button);
    expect(refresh).toHaveBeenCalledOnce();
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    act(() => finish());
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('false'));
    expect(f.problems).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await userEvent.click(button);
    await waitFor(() =>
      expect(f.problems).toHaveBeenCalledWith(
        expect.objectContaining({title: '미디어를 새로 고칠 수 없습니다.'}),
      ),
    );
  });

  it('restores and saves the media list view', async () => {
    const fixture = mediaFixture();
    vi.spyOn(fixture.api.ui, 'get').mockResolvedValue({
      mediaBrowser: {view: 'list', columns: 3},
    });
    const save = vi.spyOn(fixture.api.ui, 'setRememberedView');
    setup(fixture);
    const list = screen.getByRole('button', {name: '목록 보기'});
    await waitFor(() => expect(list.getAttribute('aria-pressed')).toBe('true'));
    const slider = screen.getByRole('slider', {name: '타일 크기'});
    expect(slider).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', {name: '격자 보기'}));
    expect(save).toHaveBeenCalledWith({mediaBrowser: {view: 'grid'}});
    expect(slider).toHaveProperty('disabled', false);
    expect(slider.getAttribute('aria-valuetext')).toBe('3열');
  });

  it('restores and saves the media tile size', async () => {
    const fixture = mediaFixture();
    vi.spyOn(fixture.api.ui, 'get').mockResolvedValue({
      mediaBrowser: {columns: 3},
    });
    const save = vi.spyOn(fixture.api.ui, 'setRememberedView');
    setup(fixture);
    const slider = screen.getByRole('slider', {name: '타일 크기'});
    await waitFor(() =>
      expect(slider.getAttribute('aria-valuetext')).toBe('3열'),
    );
    fireEvent.change(slider, {target: {value: '6'}});
    expect(save).toHaveBeenCalledWith({mediaBrowser: {columns: 4}});
  });

  it.each([
    {chosen: [2], expected: [2]},
    {chosen: [2, 1, 3], expected: [3, 1, 2]},
    {chosen: [2, 4, 3], expected: [3, 2]},
  ])(
    'adds the chosen tiles $chosen in drawer order in one undo step',
    async ({chosen, expected}) => {
      const items = itemFixture();
      const original = items.service().service.order;
      const media = mediaFixture(
        mediaDocument([
          mediaItem(3, {kind: 'image', file: 'three.png'}),
          mediaItem(4, {kind: 'audio', file: 'four.mp3'}),
          mediaItem(1, {kind: 'image', file: 'one.png'}),
          mediaItem(2),
        ]),
      );
      useShow.setState({
        serviceId: fixtureServiceId,
        readOnly: false,
        openItemId: null,
        rows: [],
      });
      onTestFinished(() =>
        useShow.setState({serviceId: null, openItemId: null, rows: []}),
      );
      const {problems} = setup({
        ...media,
        api: {
          ...media.api,
          services: items.api.services,
          content: items.api.content,
        },
      });
      await waitFor(() =>
        expect(useOpenService.getState().service?.id).toBe(fixtureServiceId),
      );
      for (const id of chosen) {
        fireEvent.click(await tile(`Invented ${id}`), {ctrlKey: true});
      }
      fireEvent.contextMenu(await tile('Invented 2'));
      fireEvent.click(
        await screen.findByRole('menuitem', {name: '예배 순서에 추가'}),
      );
      await waitFor(() =>
        expect(items.service().service.order).toHaveLength(
          original.length + expected.length,
        ),
      );
      const added = items.service().service.order.slice(original.length);
      expect(
        added.map(item => (isItemOfKind(item, 'media') ? item.media : null)),
      ).toEqual(expected.map(mediaId));
      if (chosen.includes(4)) {
        expect(problems).toHaveBeenCalledWith(
          expect.objectContaining({
            title: '오디오를 배경으로 사용할 수 없습니다.',
          }),
        );
      }
      await act(async () => {
        await undoService();
      });
      expect(items.service().service.order).toEqual(original);
    },
  );

  it('refuses a stale add callback when the media file becomes missing', async () => {
    const items = itemFixture();
    const media = mediaFixture(mediaDocument([mediaItem(1, {name: 'Dawn'})]));
    const edit = vi.spyOn(items.api.content, 'edit');
    const menuEntries = vi.spyOn(mediaMenus, 'mediaTileMenuEntries');
    onTestFinished(() => menuEntries.mockRestore());
    useShow.setState({
      serviceId: fixtureServiceId,
      readOnly: false,
      openItemId: fixtureItems.arranged,
      rows: [],
    });
    onTestFinished(() =>
      useShow.setState({serviceId: null, openItemId: null, rows: []}),
    );
    setup({
      ...media,
      api: {
        ...media.api,
        services: items.api.services,
        songs: items.api.songs,
        content: items.api.content,
      },
    });
    fireEvent.contextMenu(await tile('Dawn'));
    await screen.findByRole('menuitem', {name: '예배 순서에 추가'});
    const actions = menuEntries.mock.calls.at(-1)?.[1];
    if (actions?.addToService === undefined) {
      throw new Error('Missing add action');
    }
    act(() => media.pushMissing([mediaId(1)]));
    act(() => actions.addToService?.(mediaId(1)));
    expect(edit).not.toHaveBeenCalled();
    expect(items.service().service.order).toHaveLength(5);
  });

  it('does not add media to the 예배 순서 from 진행', async () => {
    setup(undefined, undefined, 'show');
    fireEvent.contextMenu(await tile('Dawn'));
    await screen.findByRole('menuitem', {name: '출력'});
    expect(screen.queryByRole('menuitem', {name: '예배 순서에 추가'})).toBe(
      null,
    );
  });

  it.each(['cancel', 'failed', 'complete'] as const)(
    'leaves the current workspace until a panel import completes: %s',
    async outcome => {
      const f = setup(undefined, undefined, 'show');
      await tile('Dawn');
      f.importFiles.mockResolvedValue({
        ok: true,
        value:
          outcome === 'cancel'
            ? []
            : [
                {
                  mediaId: mediaId(4),
                  fileName: 'New.mp4',
                  phase: 'queued',
                  percent: 0,
                },
              ],
      });
      await userEvent.click(screen.getByRole('button', {name: '가져오기…'}));
      expect(f.navigate).not.toHaveBeenCalled();
      if (outcome !== 'cancel') {
        act(() => {
          if (outcome === 'complete') {
            f.pushDocument(mediaDocument([mediaItem(4)], 2));
          }
          f.pushProgress(
            outcome === 'complete'
              ? {
                  mediaId: mediaId(4),
                  fileName: 'New.mp4',
                  phase: 'complete',
                  percent: 100,
                }
              : {
                  mediaId: mediaId(4),
                  fileName: 'New.mp4',
                  phase: 'failed',
                  percent: 0,
                  message: 'Invented failure',
                },
          );
        });
      }
      expect(f.navigate).toHaveBeenCalledTimes(outcome === 'complete' ? 1 : 0);
    },
  );
  it('uses the audio item menu inside an audio playlist', async () => {
    const fixture = mediaFixture(
      mediaDocument(
        [
          mediaItem(1, {
            name: 'Invented audio',
            kind: 'audio',
            file: 'invented.mp3',
          }),
        ],
        1,
        {
          audioPlaylists: [
            {
              id: audioPlaylistId(1),
              name: 'Hymns',
              items: [mediaId(1)],
              loop: false,
            },
          ],
        },
      ),
    );
    setup(fixture, {kind: 'audio', id: audioPlaylistId(1)});
    fireEvent.click(screen.getByRole('button', {name: 'Choose list'}));
    const grid = await screen.findByRole('listbox', {name: 'Hymns'});
    const contextTarget = await within(grid).findByRole('option', {
      name: 'Invented audio',
    });
    fireEvent.contextMenu(contextTarget);
    expect(contextTarget.hasAttribute('data-menu-target')).toBe(true);
    const menu = screen.getByRole('menu', {name: '미디어 메뉴'});
    expect(
      [...menu.querySelectorAll('[role="menuitem"], [role="separator"]')].map(
        item =>
          item.getAttribute('role') === 'separator' ? '|' : item.textContent,
      ),
    ).toEqual([
      '속성',
      '이름 바꾸기',
      '|',
      '복제',
      '|',
      '파일 위치 열기',
      '|',
      '삭제',
    ]);
    fireEvent.click(within(menu).getByRole('menuitem', {name: '삭제'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await vi.waitFor(() =>
      expect(fixture.edit).toHaveBeenCalledWith({
        type: 'media.delete',
        mediaId: mediaId(1),
      }),
    );
  });

  afterEach(resetTooltips);
  it.each(['media', 'audio'] as const)(
    'drops native files into the selected %s playlist and shows copy progress',
    async kind => {
      const id = kind === 'media' ? playlistId(1) : audioPlaylistId(1);
      const document = mediaDocument([], 1, {
        playlists: [{id: playlistId(1), name: 'Target', items: []}],
        audioPlaylists: [
          {id: audioPlaylistId(1), name: 'Target', items: [], loop: true},
        ],
      });
      const {importFiles, pathForFile} = setup(mediaFixture(document), {
        kind,
        id,
      });
      fireEvent.click(screen.getByRole('button', {name: 'Choose list'}));
      const grid = await screen.findByRole('listbox', {name: 'Target'});
      const file = new File(['Invented bytes'], 'dropped.mp3');
      pathForFile.mockReturnValue('C:\\media\\dropped.mp3');
      importFiles.mockResolvedValue({
        ok: true,
        value: [
          {
            mediaId: mediaId(9),
            fileName: file.name,
            phase: 'queued',
            percent: 0,
          },
        ],
      });
      const dataTransfer = {
        types: ['Files'],
        files: [file],
        dropEffect: 'none',
      };
      expect(fireEvent.dragOver(grid, {dataTransfer})).toBe(false);
      expect(dataTransfer.dropEffect).toBe('copy');
      expect(fireEvent.drop(grid, {dataTransfer})).toBe(false);
      expect(importFiles).toHaveBeenCalledExactlyOnceWith({
        source: {kind: 'files', paths: ['C:\\media\\dropped.mp3']},
        playlist: {kind, id},
      });
      const copying = await within(grid).findByRole('option', {
        name: file.name,
      });
      expect(within(copying).getByRole('progressbar')).toBeDefined();
    },
  );

  it.each(['loading', 'readOnly'] as const)(
    'blocks file navigation and import while %s',
    async state => {
      const fixture = mediaFixture({...mediaDocument([]), access: 'readOnly'});
      if (state === 'loading') {
        vi.spyOn(fixture.api.media, 'get').mockReturnValue(
          new Promise<MediaDocument>(() => undefined),
        );
      }
      const {importFiles, pathForFile} = setup(fixture);
      const grid = screen.getByRole('listbox', {name: '모든 미디어'});
      await act(() => Promise.resolve());
      const buttons = screen.getAllByRole('button', {name: '가져오기…'});
      for (const each of buttons) {
        expect(each.getAttribute('aria-disabled')).toBe('true');
      }
      const [button] = buttons;
      if (button === undefined) throw new Error('Missing 가져오기 button');
      expect((await hoverForTooltip(button))?.textContent).toBe(
        state === 'loading'
          ? '미디어를 불러오는 중'
          : '새 버전의 파일이므로 파일을 변경할 수 없습니다.',
      );
      const dataTransfer = {
        types: ['Files'],
        files: [new File(['Invented bytes'], 'clip.mp4')],
        dropEffect: 'copy',
      };
      expect(fireEvent.dragOver(grid, {dataTransfer})).toBe(false);
      expect(dataTransfer.dropEffect).toBe('none');
      expect(fireEvent.drop(grid, {dataTransfer})).toBe(false);
      expect(pathForFile).not.toHaveBeenCalled();
      expect(importFiles).not.toHaveBeenCalled();
    },
  );

  it('does not accept text drags or empty file drops', async () => {
    const {importFiles, pathForFile} = setup();
    const grid = await screen.findByRole('listbox', {name: '모든 미디어'});
    await tile('Dawn');
    const dataTransfer = {types: ['text/plain'], files: []};
    expect(fireEvent.dragOver(grid, {dataTransfer})).toBe(true);
    expect(fireEvent.drop(grid, {dataTransfer})).toBe(true);
    fireEvent.drop(grid, {dataTransfer: {types: ['Files'], files: []}});
    expect(pathForFile).not.toHaveBeenCalled();
    expect(importFiles).not.toHaveBeenCalled();
  });

  it('blocks overlapping drops and accepts the next batch after the request finishes', async () => {
    const {importFiles, pathForFile} = setup();
    await tile('Dawn');
    const grid = screen.getByRole('listbox', {name: '모든 미디어'});
    pathForFile.mockReturnValue('C:\\media\\clip.mp4');
    let finish: (result: MediaImportResult) => void = () => undefined;
    importFiles.mockReturnValueOnce(
      new Promise<MediaImportResult>(resolve => {
        finish = resolve;
      }),
    );
    onTestFinished(() => finish({ok: true, value: []}));
    const dataTransfer = {
      types: ['Files'],
      files: [new File(['Invented bytes'], 'clip.mp4')],
    };
    fireEvent.drop(grid, {dataTransfer});
    fireEvent.drop(grid, {dataTransfer});
    expect(importFiles).toHaveBeenCalledOnce();
    await act(async () => {
      finish({ok: true, value: []});
    });
    fireEvent.drop(grid, {dataTransfer});
    expect(importFiles).toHaveBeenCalledTimes(2);
  });
  it('shows every item with its thumbnail and duration, and the total size', async () => {
    const fixture = mediaFixture(
      mediaDocument([
        mediaItem(1, {name: 'Dawn', size: 1024}),
        mediaItem(2, {
          name: 'Notice',
          kind: 'image',
          file: 'notice.png',
          size: 1024,
        }),
        mediaItem(3, {
          name: 'Hymn',
          kind: 'audio',
          file: 'hymn.mp3',
          size: 1024,
        }),
      ]),
    );
    vi.spyOn(fixture.api.media, 'stamps').mockResolvedValue({
      [mediaId(1)]: 5,
      [mediaId(2)]: 6,
    });
    setup(fixture);
    const video = await tile('Dawn');
    expect(video.querySelector('img')?.getAttribute('src')).toBe(
      thumbnailSrc(mediaId(1)),
    );
    expect(video.querySelector('img')?.getAttribute('src')).toContain('?v=');
    expect(video.textContent).toContain('0:30');
    const image = await tile('Notice');
    expect(image.querySelector('img')?.getAttribute('src')).toBe(
      thumbnailSrc(mediaId(2)),
    );
    expect(image.textContent).not.toContain('0:30');
    expect((await tile('Hymn')).querySelector('img')).toBeNull();
    expect(screen.getByText('3개 3.0KB')).toBeDefined();
  });

  it('shows 미디어 없음 with 가져오기 for an empty list, and not once there are items', async () => {
    setup(mediaFixture(mediaDocument([])));
    await act(() => Promise.resolve());

    const status = screen.getByRole('status');
    expect(status.textContent).toContain('미디어 없음');
    expect(
      within(status).getByRole('button', {name: '가져오기…'}),
    ).toBeDefined();
  });

  it.each(['pending', 'rejected'] as const)(
    'shows no empty state while the list read is %s',
    async state => {
      const fixture = mediaFixture(mediaDocument([]));
      vi.spyOn(fixture.api.media, 'get').mockImplementation(() =>
        state === 'pending'
          ? new Promise<MediaDocument>(() => undefined)
          : Promise.reject(new Error('read failed')),
      );
      setup(fixture);
      await act(() => Promise.resolve());

      expect(screen.queryByRole('status')).toBeNull();
    },
  );

  it('shows no empty state while the list has items', async () => {
    setup();
    await tile('Dawn');

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('imports through the dialog and shows each copy in progress', async () => {
    const {importFiles, pushProgress} = setup();
    await tile('Dawn');
    fireEvent.click(screen.getByRole('button', {name: '가져오기…'}));
    expect(importFiles).toHaveBeenCalledWith({
      source: {kind: 'dialog'},
      playlist: null,
    });
    act(() => {
      pushProgress({
        mediaId: mediaId(9),
        fileName: 'Easter.mp4',
        phase: 'copying',
        percent: 62,
      });
    });
    const copying = await tile('Easter.mp4');
    expect(copying.getAttribute('aria-disabled')).toBe('true');
    expect(within(copying).getByRole('progressbar')).toBeDefined();
  });

  it('selects a tile on click and outputs it as the background on double click', async () => {
    const {send} = setup();
    const video = await tile('Dawn');
    fireEvent.click(video);
    expect(video.getAttribute('aria-selected')).toBe('true');
    expect(send).not.toHaveBeenCalled();
    fireEvent.doubleClick(video);
    expect(send).toHaveBeenCalledWith({
      type: 'live.batch',
      commands: [
        {type: 'layer.clear', target: 'slide'},
        {
          type: 'media.show',
          media: {
            mediaId: mediaId(1),
            loop: true,
            itemId: `media:${mediaId(1)}`,
            title: 'Dawn',
          },
        },
      ],
    });
    fireEvent.doubleClick(await tile('Hymn'));
    expect(send).toHaveBeenCalledOnce();
  });

  it('outputs in 진행 without changing selection on click or Enter', async () => {
    const {send} = setup(undefined, undefined, 'show');
    const selected = await tile('Notice');
    fireEvent.keyDown(await tile('Dawn'), {key: 'ArrowRight'});
    expect(selected.getAttribute('aria-selected')).toBe('true');
    const video = await tile('Dawn');
    await userEvent.click(video);
    expect(video.getAttribute('aria-selected')).toBe('false');
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(send).toHaveBeenCalledExactlyOnceWith({
      type: 'live.batch',
      commands: [
        {type: 'layer.clear', target: 'slide'},
        {
          type: 'media.show',
          media: {
            mediaId: mediaId(1),
            loop: true,
            itemId: `media:${mediaId(1)}`,
            title: 'Dawn',
          },
        },
      ],
    });
    video.focus();
    fireEvent.keyDown(video, {key: 'Enter'});
    expect(document.activeElement).toBe(video);
    expect(video.getAttribute('aria-selected')).toBe('false');
    expect(selected.getAttribute('aria-selected')).toBe('true');
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith({
      type: 'live.batch',
      commands: [
        {type: 'layer.clear', target: 'slide'},
        {
          type: 'media.show',
          media: {
            mediaId: mediaId(1),
            loop: true,
            itemId: `media:${mediaId(1)}`,
            title: 'Dawn',
          },
        },
      ],
    });
  });

  it.each(['show', 'prep'] as const)(
    'selects properties from the context menu without output in %s',
    async workspace => {
      const {send} = setup(undefined, undefined, workspace);
      const selected = await tile('Notice');
      const video = await tile('Dawn');
      fireEvent.keyDown(video, {key: 'ArrowRight'});
      fireEvent.contextMenu(video);
      expect(selected.getAttribute('aria-selected')).toBe('false');
      expect(video.getAttribute('aria-selected')).toBe('true');
      const properties = screen.getByRole('menuitem', {name: '속성'});
      expect(properties.getAttribute('aria-disabled')).not.toBe('true');
      fireEvent.click(properties);
      expect(video.getAttribute('aria-selected')).toBe('true');
      expect(selected.getAttribute('aria-selected')).toBe('false');
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each(['show', 'prep'] as const)(
    'relinks a missing file from a click or its menu in %s',
    async workspace => {
      const {edit, pushMissing, send} = setup(undefined, undefined, workspace);
      await tile('Dawn');
      act(() => {
        pushMissing([mediaId(1)]);
      });
      const missing = await tile('Dawn');
      expect(missing.getAttribute('data-state')).toBe('warning');
      fireEvent.click(missing);
      fireEvent.click(missing);
      fireEvent.doubleClick(missing);
      await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
      fireEvent.contextMenu(missing);
      fireEvent.click(
        await screen.findByRole('menuitem', {name: '다시 연결…'}),
      );
      expect(edit.mock.calls).toEqual([
        [{type: 'media.relink', mediaId: mediaId(1)}],
        [{type: 'media.relink', mediaId: mediaId(1)}],
      ]);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('stops a copy from its menu', async () => {
    const {edit, pushProgress} = setup();
    await tile('Dawn');
    act(() => {
      pushProgress({
        mediaId: mediaId(9),
        fileName: 'Easter.mp4',
        phase: 'queued',
        percent: 0,
      });
    });
    fireEvent.contextMenu(await tile('Easter.mp4'));
    fireEvent.click(await screen.findByRole('menuitem', {name: '복사 멈추기'}));
    expect(edit).toHaveBeenCalledWith({
      type: 'media.import.cancel',
      mediaId: mediaId(9),
    });
  });

  it('mounts only the rows near the view of a long list and reaches every tile by keyboard', async () => {
    const fixture = mediaFixture(
      mediaDocument(
        Array.from({length: 60}, (_, index) =>
          mediaItem(index + 1, {name: `Tile ${index + 1}`}),
        ),
      ),
    );
    window.llp = fixture.api;
    onTestFinished(startOpenServiceSync());
    onTestFinished(() => {
      delete window.llp;
    });
    render(
      <MediaViewProvider api={fixture.api} onProblem={vi.fn()}>
        <MediaView onProblem={vi.fn()} />
      </MediaViewProvider>,
    );
    const grid = screen.getByRole('listbox', {name: '모든 미디어'});
    await within(grid).findByRole('option', {name: 'Tile 1'});
    const mounted = within(grid).getAllByRole('option');
    const windowSize =
      (INITIAL_ROWS + OVERSCAN_ROWS * 2) * DEFAULT_MEDIA_COLUMNS;
    expect(mounted).toHaveLength(windowSize);
    expect(mounted[0]?.getAttribute('aria-setsize')).toBe('60');
    const last = mounted.at(-1);
    if (last === undefined) throw new Error('No mounted tile');
    fireEvent.click(last);
    fireEvent.keyDown(last, {key: 'ArrowDown'});
    const below = await within(grid).findByRole('option', {
      name: `Tile ${windowSize + DEFAULT_MEDIA_COLUMNS}`,
    });
    expect(below.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(below);
    fireEvent.keyDown(below, {key: 'End'});
    const end = await within(grid).findByRole('option', {name: 'Tile 60'});
    expect(end.getAttribute('aria-selected')).toBe('true');
    expect(end.getAttribute('aria-posinset')).toBe('60');
    expect(within(grid).getAllByRole('option').length).toBeLessThanOrEqual(
      windowSize,
    );
  });

  it('copies a media tile from its menu', async () => {
    const {edit} = setup();
    fireEvent.contextMenu(await tile('Dawn'));
    fireEvent.click(screen.getByRole('menuitem', {name: '복제'}));
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledExactlyOnceWith({
        type: 'media.duplicate',
        mediaId: mediaId(1),
      }),
    );
  });

  it('deletes media from 모든 미디어 without a confirmation', async () => {
    const {edit} = setup();
    const mediaTarget = await tile('Dawn');
    fireEvent.contextMenu(mediaTarget);
    expect(mediaTarget.hasAttribute('data-menu-target')).toBe(true);
    expect(
      screen
        .getAllByRole('menuitem')
        .filter(item => item.getAttribute('aria-disabled') !== 'true')
        .map(item => item.textContent),
    ).toEqual([
      '출력',
      '폴더로 옮기기',
      '속성',
      '맞춤',
      '끝나면',
      '이름 바꾸기',
      '복제',
      '파일 위치 열기',
      '삭제',
    ]);
    fireEvent.click(screen.getByRole('menuitem', {name: '삭제'}));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await vi.waitFor(() =>
      expect(edit).toHaveBeenCalledExactlyOnceWith({
        type: 'media.delete',
        mediaId: mediaId(1),
      }),
    );
  });

  async function setupDeletion(
    names: readonly string[],
    beforeReply?: (revision: number) => Promise<void>,
  ) {
    let items = names.map((name, index) =>
      mediaItem(index + 1, {name, kind: 'image', file: `${name}.png`}),
    );
    const fixture = mediaFixture(mediaDocument(items));
    let revision = 1;
    fixture.edit.mockImplementation(async change => {
      if (change.type !== 'media.delete') throw new Error('Unexpected edit');
      items = items.filter(item => item.id !== change.mediaId);
      revision++;
      fixture.pushDocument(mediaDocument(items, revision));
      await beforeReply?.(revision);
      return {ok: true, value: {id: change.mediaId, revision}};
    });
    setup(fixture);
    const first = await tile('First');
    first.focus();
    await userEvent.keyboard('{Home}');
    return fixture;
  }

  async function deleteAndCheckNeighbor(name: string) {
    await userEvent.keyboard('{Delete}');
    await waitFor(() => {
      const neighbor = screen.getByRole('option', {name});
      expect(document.activeElement).toBe(neighbor);
      expect(neighbor.getAttribute('aria-selected')).toBe('true');
    });
  }

  it.each([
    ['First', 'Second'],
    ['Second', 'Third'],
    ['Third', 'Second'],
  ])(
    'deletes the focused tile %s and selects and focuses %s',
    async (name, neighbor) => {
      await setupDeletion(['First', 'Second', 'Third']);
      (await tile(name)).focus();
      await deleteAndCheckNeighbor(neighbor);
      expect(screen.queryByRole('option', {name})).toBeNull();
    },
  );

  it('moves from the replacement tile with End after deletion', async () => {
    await setupDeletion(['First', 'Second', 'Third']);
    await deleteAndCheckNeighbor('Second');
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(await tile('Third'));
  });

  it('selects and focuses each neighbor after three successive Delete presses', async () => {
    const secondReply = Promise.withResolvers<undefined>();
    const {edit} = await setupDeletion(
      ['First', 'Second', 'Third', 'Fourth'],
      async revision => {
        if (revision === 3) await secondReply.promise;
      },
    );
    await deleteAndCheckNeighbor('Second');
    try {
      await deleteAndCheckNeighbor('Third');
    } finally {
      secondReply.resolve(undefined);
    }
    await deleteAndCheckNeighbor('Fourth');
    expect(screen.getAllByRole('option')).toEqual([await tile('Fourth')]);
    expect(edit.mock.calls.map(([change]) => change)).toEqual(
      [1, 2, 3].map(id => ({type: 'media.delete', mediaId: mediaId(id)})),
    );
  });

  it('focuses the empty grid after deleting the only tile', async () => {
    await setupDeletion(['First']);
    await userEvent.keyboard('{Delete}');
    await waitFor(() => expect(screen.queryByRole('option')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('listbox'));
  });

  it('undoes and redoes a media deletion from the keyboard without output', async () => {
    const first = mediaItem(1, {name: 'Dawn'});
    const second = mediaItem(2, {
      name: 'Notice',
      kind: 'image',
      file: 'notice.png',
    });
    const fixture = mediaFixture(mediaDocument([first, second]));
    let revision = 1;
    fixture.edit.mockImplementation(async change => {
      revision++;
      const items =
        change.type === 'media.undoDelete' ? [first, second] : [second];
      fixture.pushDocument(mediaDocument(items, revision));
      return {ok: true, value: {id: mediaId(1), revision}};
    });
    const {send} = setup(fixture, undefined, 'show');
    fireEvent.contextMenu(await tile('Dawn'));
    fireEvent.click(screen.getByRole('menuitem', {name: '삭제'}));
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: 'Dawn'})).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('option', {name: 'Notice'}),
      ),
    );
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'z',
      code: 'KeyZ',
      ctrlKey: true,
    });
    await tile('Dawn');
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'y',
      code: 'KeyY',
      ctrlKey: true,
    });
    await waitFor(() =>
      expect(screen.queryByRole('option', {name: 'Dawn'})).toBeNull(),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('deletes media at once, without a question', async () => {
    const fixture = mediaFixture(
      mediaDocument([mediaItem(1, {name: 'Dawn', size: 1024})]),
    );
    setup(fixture);
    fireEvent.contextMenu(await tile('Dawn'));
    fireEvent.click(screen.getByRole('menuitem', {name: '삭제'}));
    await vi.waitFor(() => expect(fixture.edit).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each(['격자 보기', '목록 보기'])(
    'passes F2 through a selected media item in %s without renaming',
    async view => {
      setup();
      await tile('Dawn');
      fireEvent.click(screen.getByRole('button', {name: view}));
      const item = await tile('Dawn');
      fireEvent.click(item);
      const mockBubble = vi.fn();
      document.addEventListener('keydown', mockBubble, {once: true});
      expect(fireEvent.keyDown(item, {key: 'F2', code: 'F2'})).toBe(true);
      expect(mockBubble).toHaveBeenCalledOnce();
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it.each(['격자 보기', '목록 보기'])(
    'renames in %s and reveals the file',
    async view => {
      const reveal = vi.fn();
      const fixture = mediaFixture(
        mediaDocument([mediaItem(1, {name: 'Dawn', size: 1024})]),
      );
      fixture.api.media.reveal = reveal;
      const {edit} = setup(fixture);
      fireEvent.click(screen.getByRole('button', {name: view}));
      fireEvent.contextMenu(await tile('Dawn'));
      fireEvent.click(screen.getByRole('menuitem', {name: '파일 위치 열기'}));
      expect(reveal).toHaveBeenCalledExactlyOnceWith(mediaId(1));

      fireEvent.contextMenu(await tile('Dawn'));
      fireEvent.click(screen.getByRole('menuitem', {name: '이름 바꾸기'}));
      const field = await screen.findByRole('textbox', {name: '미디어 이름'});
      expect(field.closest('[role="option"]')).not.toBeNull();
      for (const key of ['Delete', 'ArrowDown', ' ', 'F1']) {
        fireEvent.keyDown(field, {key});
        expect(document.activeElement).toBe(field);
      }
      fireEvent.change(field, {target: {value: ''}});
      expect(field.getAttribute('aria-invalid')).toBe('true');
      fireEvent.change(field, {target: {value: '새벽'}});
      fireEvent.keyDown(field, {key: 'Enter'});
      await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
      const [sent] = edit.mock.calls[0] ?? [];
      expect(sent).toMatchObject({
        type: 'media.properties.update',
        mediaId: mediaId(1),
        changes: {name: '새벽'},
      });
    },
  );

  it('stops a media name longer than the name limit in the name field', async () => {
    const {edit} = setup(
      mediaFixture(mediaDocument([mediaItem(1, {name: 'Dawn'})])),
    );
    fireEvent.contextMenu(await tile('Dawn'));
    fireEvent.click(screen.getByRole('menuitem', {name: '이름 바꾸기'}));
    const field = await screen.findByRole('textbox', {name: '미디어 이름'});
    expect(field.closest('[role="option"]')).not.toBeNull();
    fireEvent.change(field, {
      target: {value: 'ㄱ'.repeat(MEDIA_LIMITS.name + 1)},
    });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(edit).not.toHaveBeenCalled();
  });

  it('offers only properties and the file location for a list a newer version wrote', async () => {
    const fixture = mediaFixture({
      ...mediaDocument([mediaItem(1, {name: 'Dawn'})]),
      access: 'readOnly',
    });
    window.llp = fixture.api;
    onTestFinished(startOpenServiceSync());
    onTestFinished(() => {
      delete window.llp;
    });
    render(
      <MediaViewProvider api={fixture.api} onProblem={vi.fn()}>
        <MediaView onProblem={vi.fn()} />
      </MediaViewProvider>,
    );
    fireEvent.contextMenu(await tile('Dawn'));
    expect(
      screen
        .getAllByRole('menuitem')
        .filter(item => item.getAttribute('aria-disabled') !== 'true')
        .map(item => item.textContent),
    ).toEqual(['출력', '속성', '파일 위치 열기']);
  });
});
