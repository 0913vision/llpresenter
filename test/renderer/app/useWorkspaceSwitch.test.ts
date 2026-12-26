import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  waitFor,
} from '@testing-library/react';
import {afterEach, beforeEach, expect, it} from 'vitest';
import {
  sampleService,
  seedSampleService,
} from '@fixtures/renderer/session/sampleService';
import {editorSong} from '@fixtures/renderer/features/songs/editorFixture';
import {useWorkspaceSwitch} from '@renderer/app/useWorkspaceSwitch';
import {
  closeSongDraft,
  editSongTitle,
  useSongDraft,
  openSongDraft,
  requestLeaveSong,
} from '@renderer/features/songs/draft';
import {openInLibrary, usePrepTarget} from '@renderer/session/prepTarget';
import {
  applyService,
  openItem,
  openServiceOrder,
  selectTile,
} from '@renderer/session/show/show';
import {useShow} from '@renderer/session/show/showStore';
import {lyricsSlide} from '@fixtures/core/slides';

beforeEach(seedSampleService);

afterEach(() => {
  cleanup();
  applyService(null);
  closeSongDraft();
  usePrepTarget.setState({
    target: null,
    preview: null,
    request: 0,
    requested: 'prep',
  });
});

it('selects the first row after switching to prep even when the service arrived first', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => result.current.switchTo('library'));
  const next = {...sampleService, id: 'next'};
  act(() => applyService(next));
  expect(result.current.orderFocus).toBeUndefined();
  act(() => openServiceOrder(next));
  expect(result.current.workspace).toBe('prep');
  expect(useShow.getState().openItemId).toBe(next.rows[0]?.id);
  expect(result.current.orderFocus).toBeDefined();
});

it('opens an empty order where the add control is available', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => openServiceOrder({...sampleService, rows: [], tiles: {}}));
  expect(result.current.workspace).toBe('prep');
  expect(useShow.getState().openItemId).toBeNull();
});

it('opens the first item in show after creating a service in prep', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => result.current.switchTo('prep'));
  act(() => openServiceOrder({...sampleService, id: 'new'}));
  act(() => result.current.switchTo('show'));
  expect(useShow.getState()).toMatchObject({
    openItemId: 'countdown',
    selectedTile: 0,
  });
});

it('returns from the library to the same prep row and slide', async () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  expect(result.current.backTarget).toBeNull();
  act(() => result.current.switchTo('prep'));
  const preview = {
    scope: 'item:song-river',
    slideId: lyricsSlide(2, 'Preview').id,
  };
  act(() => {
    openItem('song-river');
    selectTile(2);
    usePrepTarget.setState({preview});
    openInLibrary(() => openSongDraft(editorSong(1)), requestLeaveSong);
  });
  expect(result.current.workspace).toBe('library');
  expect(result.current.backTarget).toBe('prep');
  act(() => usePrepTarget.setState({preview: null}));
  act(() => result.current.back());
  await waitFor(() => expect(result.current.workspace).toBe('prep'));
  expect(useShow.getState()).toMatchObject({
    serviceId: 'sample',
    openItemId: 'song-river',
    selectedTile: 2,
  });
  expect(usePrepTarget.getState().preview).toEqual(preview);
  expect(result.current.backTarget).toBe('show');
});

it('leaves history and the current workspace intact when a jump is declined', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() =>
    openInLibrary(
      () => openSongDraft(editorSong(1)),
      () => undefined,
    ),
  );
  expect(result.current.workspace).toBe('show');
  expect(result.current.backTarget).toBeNull();
});

it('skips a removed row and leaves Alt+Left to a focused text box', async () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => result.current.switchTo('prep'));
  act(() => openItem('song-river'));
  act(() => result.current.switchTo('screens'));
  act(() =>
    useShow.setState(state => ({
      rows: state.rows.filter(row => row.id !== 'song-river'),
    })),
  );
  expect(result.current.backTarget).toBe('show');
  const input = document.createElement('input');
  document.body.append(input);
  try {
    input.focus();
    const chord = {key: 'ArrowLeft', code: 'ArrowLeft', altKey: true};
    expect(fireEvent.keyDown(input, chord)).toBe(true);
    expect(result.current.workspace).toBe('screens');
    expect(fireEvent.keyDown(document.body, chord)).toBe(false);
    await waitFor(() => expect(result.current.workspace).toBe('show'));
    expect(result.current.backTarget).toBeNull();
  } finally {
    input.remove();
  }
});

it('opens an empty library on a plain switch after editing a saved song', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => openInLibrary(() => openSongDraft(editorSong(1))));
  expect(useSongDraft.getState().draft?.song.id).toBe(editorSong(1).song.id);
  act(() => result.current.switchTo('show'));
  act(() => result.current.switchTo('library'));
  expect(result.current.workspace).toBe('library');
  expect(useSongDraft.getState().draft).toBeNull();
});

it('retains an unsaved song when returning to the library', () => {
  const {result} = renderHook(() => useWorkspaceSwitch(undefined));
  act(() => openInLibrary(() => openSongDraft(editorSong(1))));
  act(() => editSongTitle('Changed'));
  const draft = useSongDraft.getState().draft;
  act(() => result.current.switchTo('prep'));
  act(() => result.current.switchTo('library'));
  expect(result.current.workspace).toBe('library');
  expect(useSongDraft.getState().draft).toBe(draft);
});
