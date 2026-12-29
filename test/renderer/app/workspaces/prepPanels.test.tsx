import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {useLayoutEffect, useState} from 'react';
import {attachWorkspaceNavigation} from '@renderer/session/navigationHistory';
import userEvent from '@testing-library/user-event';
import {ControlSession} from '@renderer/app/controlSession';
import {usePrepActions} from '@renderer/app/usePrepActions';
import {useUndoReveal} from '@renderer/app/shell/workspace/useUndoReveal';
import {
  editorFixture,
  editorSong,
} from '@fixtures/renderer/features/songs/editorFixture';
import {
  itemId,
  openServiceFixture,
} from '@fixtures/renderer/session/openServiceFixture';
import {useThemes} from '@renderer/platform/documents/themes';
import {themes, themeScreens} from '@fixtures/core/themeOutput';
import {undoTimeline} from '@renderer/platform/undo/undoTimeline';
import {afterEach, expect, it, vi} from 'vitest';
import {createSongId} from '@core/schema/common/ids';
import {SONG_SCHEMA_VERSION} from '@core/schema/songs/song';
import {
  useLibraryPanels,
  usePrepPanels,
} from '@renderer/app/workspaces/prepPanels';
import {
  closeSongDraft,
  openSongDraft,
  useSongDraft,
} from '@renderer/features/songs/draft';
import {closePrepEditor, usePrepTarget} from '@renderer/session/prepTarget';
import {lyricsSlide} from '@fixtures/core/slides';
import type {NotesPaneSettings} from '@renderer/app/slideNotes/PrepNotesLayout';
import {createMemoryColumnWidthStore} from '@renderer/app/shell/columns/columnWidthStore';
import {WorkspaceSelections} from '@renderer/session/show/workspaceSelections';

const notesPane: NotesPaneSettings = {
  sizeClass: 'wide',
  store: createMemoryColumnWidthStore(),
  collapsed: false,
  onCollapsedChange: () => undefined,
};

afterEach(() => {
  vi.restoreAllMocks();
  closeSongDraft();
  closePrepEditor();
  document.body.replaceChildren();
});

let editorItem = 0;

function setupEditors(initial: 'prep' | 'library' = 'prep') {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  useThemes.setState({themes: themes(), screens: themeScreens});
  const fixture = editorFixture();
  const song = editorSong(1).song;
  const id = itemId(++editorItem);
  openServiceFixture([
    {
      id,
      kind: 'song',
      song: song.id,
      name: '첫 항목',
      slides: song.slides,
    },
  ]);
  if (initial === 'prep') new WorkspaceSelections().activate('prep');
  const session = new ControlSession(fixture.api);
  function Editors() {
    const [workspace, setWorkspace] = useState(initial);
    useLayoutEffect(
      () =>
        attachWorkspaceNavigation((next, apply, guard) => {
          const commit = () => {
            if (next === 'prep' || next === 'library') setWorkspace(next);
            apply();
          };
          if (guard) guard(commit);
          else commit();
        }),
      [],
    );
    const target = usePrepTarget(view => view.target);
    const actions = usePrepActions(session, workspace);
    useUndoReveal(actions.openSong, workspace);
    const prep = usePrepPanels({
      prep: actions.prep,
      target,
      notesPane,
      onProblem: undefined,
      onOpenPrep: actions.onOpenPrep,
      onShowInLibrary: actions.openSong,
    });
    const library = useLibraryPanels({
      prep: actions.prep,
      notesPane,
      onProblem: undefined,
    });
    return (
      <>
        {workspace === 'prep' ? (
          <div data-workspace-frame="prep">
            {prep.partsOf('예배 순서').body}
            {target === null && prep.partsOf('라이브러리').embedded}
            {prep.partsOf('편집').embedded}
            {target === null && prep.partsOf('세부정보').embedded}
          </div>
        ) : (
          <div data-workspace-frame="library">
            {library.partsOf('라이브러리').embedded}
            {library.partsOf('편집').embedded}
            {library.partsOf('슬라이드 속성').embedded}
          </div>
        )}
        <button onClick={() => actions.onOpenPrep(id, 1)}>진행 편집</button>
        <button onClick={() => actions.openSong(song.id)}>검색 결과</button>
      </>
    );
  }
  render(<Editors />);
  return {id, song, user: userEvent.setup()};
}

it('shows the selected library tab and clears both placeholders on opening a song', async () => {
  const {user} = setupEditors('library');
  expect(screen.getByText('선택한 곡 없음')).toBeTruthy();
  expect(
    within(screen.getByRole('region', {name: '편집'})).getByText(
      '선택한 곡 없음',
    ),
  ).toBeTruthy();
  const preview = within(screen.getByRole('region', {name: '슬라이드 속성'}));
  expect(preview.getByText('미리보기')).toBeTruthy();
  expect(preview.getByText('선택한 슬라이드 없음')).toBeTruthy();
  expect(screen.getByText('선택한 슬라이드 없음')).toBeTruthy();
  await user.click(screen.getByText('악보'));
  expect(screen.getByText('선택한 악보 없음')).toBeTruthy();
  await user.click(screen.getByText('곡'));
  await user.dblClick(await screen.findByRole('option', {name: /새 노래 1/u}));
  expect(screen.queryByText('선택한 곡 없음')).toBeNull();
  expect(screen.queryByText('선택한 슬라이드 없음')).toBeNull();
});

function slide(index: number) {
  return document.querySelector(
    `[data-song-slide][data-slide-index="${index}"]`,
  );
}

it.each(['Ctrl Enter', 'double click'])(
  'focuses the order item opened by %s and returns to the row',
  async action => {
    const {user} = setupEditors();
    const row = screen.getByRole('option', {name: /첫 항목/u});
    if (action === 'Ctrl Enter') {
      act(() => row.focus());
      await user.keyboard('{Control>}{Enter}{/Control}');
    } else await user.dblClick(row);
    expect(document.activeElement).toBe(slide(0));
    await user.keyboard('{ArrowRight}');
    expect(slide(1)?.getAttribute('aria-selected')).toBe('true');
    await user.keyboard('{Enter}{Escape}');
    expect(document.activeElement).toBe(slide(1));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(
      screen.getByRole('option', {name: /첫 항목/u}),
    );
    await user.dblClick(screen.getByRole('option', {name: /첫 항목/u}));
    expect(document.activeElement).toBe(slide(1));
  },
);

it('focuses the slide chosen with the details edit button', async () => {
  const {user} = setupEditors();
  expect(screen.getByText('선택한 항목 없음')).toBeTruthy();
  await user.click(screen.getByRole('option', {name: /첫 항목/u}));
  expect(screen.queryByText('선택한 항목 없음')).toBeNull();
  const details = within(await screen.findByRole('region', {name: '세부정보'}));
  const second = details.getAllByRole('option')[1];
  if (!second) throw new Error('Missing second slide');
  await user.click(second);
  await user.click(details.getByRole('button', {name: '편집'}));
  expect(document.activeElement).toBe(slide(1));
});

it('takes focus at the requested slide from show and at the first slide from search', async () => {
  const {user} = setupEditors();
  await user.click(screen.getByRole('button', {name: '진행 편집'}));
  expect(document.activeElement).toBe(slide(1));
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', {name: '검색 결과'}));
  await waitFor(() => expect(document.activeElement).toBe(slide(0)));
});

it.each(['prep', 'library'] as const)(
  'opens a library song for editing from %s',
  async workspace => {
    const {user} = setupEditors(workspace);
    const frame = document.querySelector(
      `[data-workspace-frame="${workspace}"]`,
    );
    if (!(frame instanceof HTMLElement)) throw new Error('Missing workspace');
    if (workspace === 'prep') {
      await user.click(screen.getByRole('tab', {name: '준비 라이브러리'}));
    }
    const row = await within(frame).findByRole('option', {name: /새 노래 1/u});
    act(() => row.focus());
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(document.activeElement).toBe(slide(0)));
    await user.keyboard('{Escape}');
    await user.dblClick(screen.getByRole('option', {name: /새 노래 1/u}));
    await waitFor(() => expect(document.activeElement).toBe(slide(0)));
  },
);

it('shows the song under the arrow keys without taking focus from the library list', async () => {
  const {user} = setupEditors('library');
  const first = await screen.findByRole('option', {name: /새 노래 1/u});
  act(() => first.focus());
  await user.keyboard('{ArrowDown}');
  const second = screen.getByRole('option', {name: /새 노래 2/u});
  await waitFor(() =>
    expect(useSongDraft.getState().draft?.song.title).toBe('새 노래 2'),
  );
  expect(document.activeElement).toBe(second);
  await user.keyboard('{Control>}{Enter}{/Control}');
  await waitFor(() => expect(document.activeElement).toBe(slide(0)));
});

it('takes focus on the slide that undo brings back into the editor', async () => {
  const {id, song} = setupEditors();
  const owner = {
    replay: () => Promise.resolve(true),
    place: () => ({
      kind: 'service' as const,
      itemId: id,
      slideId: song.slides[1]?.id ?? '',
    }),
  };
  undoTimeline.showTab('prep');
  undoTimeline.record(owner);
  try {
    await act(() => undoTimeline.replay('undo', vi.fn()));
    expect(document.activeElement).toBe(slide(1));
  } finally {
    undoTimeline.forget(owner);
  }
});

function openSong(): void {
  openSongDraft({
    song: {
      format: 'llsong',
      schemaVersion: SONG_SCHEMA_VERSION,
      id: createSongId('00000000-0000-4000-8000-000000000201'),
      title: '주만 바라볼지라',
      slides: [lyricsSlide(1, '가사')],
    },
    revision: 1,
    access: 'editable',
  });
}

it('keeps the 라이브러리 columns with an empty editor when the open song is deleted, never the 예배 순서, so 실행 취소 can bring it back', () => {
  act(openSong);
  const view = renderHook(() =>
    useLibraryPanels({prep: undefined, onProblem: undefined, notesPane}),
  );
  // NOTE(0913vision): A song deleted while it is open closes its draft alone,
  // as here.
  act(closeSongDraft);
  view.rerender();
  expect(view.result.current.columns.flat()).toEqual([
    '라이브러리',
    '편집',
    '슬라이드 속성',
  ]);
});

it('leaves 준비 to the 예배 순서 and its items while a library song is open in 라이브러리', () => {
  act(openSong);
  const view = renderHook(() =>
    usePrepPanels({
      prep: undefined,
      target: null,
      notesPane,
      onProblem: undefined,
      onOpenPrep: undefined,
      onShowInLibrary: undefined,
    }),
  );
  expect(view.result.current.columns.flat()).toEqual([
    '라이브러리',
    '예배 순서',
    '세부정보',
  ]);
});

function libraryRows(): readonly [HTMLElement, HTMLElement] {
  const frame = document.createElement('div');
  frame.dataset['workspaceFrame'] = 'library';
  const list = document.createElement('div');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', '라이브러리 곡');
  const rows = ['00000000-0000-4000-8000-000000000201', 'other'].map(value => {
    const row = document.createElement('div');
    row.setAttribute('role', 'option');
    row.dataset['value'] = value;
    row.tabIndex = -1;
    row.scrollIntoView = vi.fn();
    list.append(row);
    return row;
  });
  frame.append(list);
  document.body.append(frame);
  const [open, other] = rows;
  if (open === undefined || other === undefined) throw new Error('rows');
  return [open, other];
}

it('leaves the focus on the row just clicked when the song before closes to open it', () => {
  const [, clicked] = libraryRows();
  act(openSong);
  const view = renderHook(() =>
    useLibraryPanels({prep: undefined, onProblem: undefined, notesPane}),
  );
  clicked.focus();
  act(closeSongDraft);
  view.rerender();
  expect(document.activeElement).toBe(clicked);
});

it('gives the focus back to the song row when closing the song took the focus away', () => {
  const [open] = libraryRows();
  act(openSong);
  const view = renderHook(() =>
    useLibraryPanels({prep: undefined, onProblem: undefined, notesPane}),
  );
  act(closeSongDraft);
  view.rerender();
  expect(document.activeElement).toBe(open);
});
